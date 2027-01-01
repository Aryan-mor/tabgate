import { createHash } from "node:crypto";
import type { VideoFile } from "@packages/protocol/files";
import { NEW_FLOW_PROJECT } from "@packages/protocol/flow-project";
import type { VideoStep } from "@packages/protocol/videos";
import type { JobDoor } from "../../extension-link/chrome-jobs";
import { startVideoJob, type VideoFailed } from "../../flow/video-job";
import { ApiError, toApiError, type ApiErrorCode } from "../api-error";
import type { FlowProjectStore } from "../pictures/flow-project";
import { createOutcome, failureCode, refusalError, type Plan, type Reply, type Run } from "../run";
import { now } from "../wire";
import type { VideoBudget } from "./video-budget";
import type { VideoTask } from "./video-request";
import type { VideoKey, VideoRecord, VideoStore } from "./video-store";

/** What a program needs to offer videos. */
export interface VideoOptions {
  budget: VideoBudget;
  store: VideoStore;
  /** How long one job may take. */
  timeoutMs?: number | undefined;
}

/** One video of one app, and the accounts the caller narrows it to. */
export interface VideoOrderOptions {
  accounts?: readonly string[] | undefined;
  key: VideoKey;
  task: VideoTask;
}

const ALREADY_SENT =
  "This request was already sent to Flow, and there is no video of it here. Look in Flow. To make it again, and pay again, use a new request id.";

const FAILURE_CODES = {
  failed: "flow_failed",
  lost: "page_failed",
  page: "page_failed",
  policy: "flow_policy",
  quota: "flow_quota",
  timeout: "flow_timeout",
} as const satisfies Record<VideoFailed["code"], ApiErrorCode>;

const codeOf = ({ code, error, isWarning, reason }: VideoFailed): ApiErrorCode => {
  if (error instanceof ApiError) {
    return error.code;
  }
  return isWarning || reason ? failureCode(isWarning, reason) : FAILURE_CODES[code];
};

const isMp4 = ({ bytes }: VideoFile): boolean =>
  Buffer.from(bytes.subarray(4, 8)).toString("latin1") === "ftyp";

/** A note that cannot be saved must not break the connection to the extension. */
const note = (store: VideoStore, key: VideoKey, record: VideoRecord): void => {
  try {
    store.write(key, record);
  } catch {
    // The note that was written before the order was sent still keeps the id from being reused.
  }
};

const videoReply = (path: string, { credits, file }: VideoRecord): Reply => ({
  body: { created: now(), credits, data: [{ ...file, path }] },
  events: [],
});

/** The answer for an id that was sent before, also after a restart. Nothing is sent again. */
const replay = (store: VideoStore, key: VideoKey, record: VideoRecord): Run => {
  if (record.error) {
    throw new ApiError(record.error.code, record.error.message);
  }
  if (!record.file) {
    throw new ApiError("request_id_used", ALREADY_SENT);
  }
  return {
    cancel: () => undefined,
    isSent: () => true,
    opened: () => null,
    outcome: Promise.resolve({ ok: true, reply: videoReply(store.pathOf(key), record) }),
    progress: () => ({ kind: "video", step: "saving" }),
  };
};

const askFlowVideo = (
  jobs: JobDoor,
  project: FlowProjectStore,
  { budget, store, timeoutMs }: VideoOptions,
  { accounts, key, task }: VideoOrderOptions,
  content: string,
  onProgress: () => void,
): Run => {
  budget.check();
  const { fail, outcome, succeed } = createOutcome();
  const record: VideoRecord = { content, credits: null, error: null, file: null };
  let step: VideoStep | "inLine" = "inLine";
  let isPressed = false;
  // With Chrome gone, the press may have happened without being reported.
  let isLostJob = false;
  /** A person who was asked to press may have paid for a second video. */
  let hasAskedPerson = false;
  let isClaimed = false;
  let opened: string | null = null;
  let isOver = false;
  let giveBack = (): void => undefined;

  /** Before anything is sent: counts the video and writes the note, once for all accounts. */
  const claim = (): void => {
    if (isClaimed) {
      return;
    }
    const refund = budget.claim();
    try {
      store.write(key, record);
    } catch (error) {
      refund();
      throw error;
    }
    isClaimed = true;
    giveBack = () => {
      refund();
      store.remove(key);
    };
  };

  /** What was certainly not pressed costs nothing and may be asked for again. */
  const settleFailure = (code: ApiErrorCode, message: string, isLost: boolean): void => {
    // A stop that comes after the end must not overwrite what is known about the video.
    if (isOver) {
      return;
    }
    isOver = true;
    if (isPressed) {
      note(store, key, { ...record, error: { code, message } });
    } else if (isLost) {
      isLostJob = true;
    } else {
      giveBack();
    }
    fail(code, message);
  };

  const setStep = (next: VideoStep, credits?: number): void => {
    step = next;
    hasAskedPerson ||= next === "waitingForPress";
    isPressed ||= next === "making" || next === "saving";
    if (credits !== undefined) {
      record.credits = credits;
      note(store, key, record);
    }
    onProgress();
  };

  const saveVideo = (file: VideoFile): void => {
    if (!isMp4(file)) {
      settleFailure("page_failed", "What Flow gave is not an mp4. Look in Flow.", false);
      return;
    }
    isOver = true;
    succeed(() => {
      const path = store.save(key, file.bytes);
      record.file = { bytes: file.bytes.length, mediaType: file.mediaType };
      store.write(key, record);
      return videoReply(path, record);
    });
  };

  const started = startVideoJob(
    jobs,
    {
      accounts,
      claim,
      flowProject: (account) => project.read(account) ?? NEW_FLOW_PROJECT,
      frames: task.frames,
      request: { prompt: task.prompt },
      timeoutMs,
    },
    {
      onAccountRefused: () => {
        if (hasAskedPerson) {
          return false;
        }
        // Flow charged nothing, or never got as far as the button.
        isPressed = false;
        record.credits = null;
        step = "inLine";
        onProgress();
        return true;
      },
      onFailed: (failed) => {
        settleFailure(codeOf(failed), failed.problem, failed.code === "lost");
      },
      onFile: saveVideo,
      onOpened: (path, account) => {
        opened = path;
        project.write(path, account);
        onProgress();
      },
      onStep: setStep,
    },
  );
  if (!started.ok) {
    if ("error" in started && started.error instanceof ApiError) {
      throw started.error;
    }
    giveBack();
    throw "error" in started ? toApiError(started.error) : refusalError(started);
  }
  step = started.step;

  return {
    cancel: () => {
      started.stop();
      settleFailure("request_stopped", "The request was stopped.", false);
    },
    isSent: () => isPressed || isLostJob,
    opened: () => opened,
    outcome,
    progress: () => ({ kind: "video", step }),
  };
};

export const planVideo = (
  jobs: JobDoor,
  project: FlowProjectStore,
  videos: VideoOptions,
  options: VideoOrderOptions,
): Plan => {
  const { frames, prompt } = options.task;
  const content = createHash("sha256")
    .update(
      JSON.stringify([
        prompt,
        ...frames.map(({ bytes }) => createHash("sha256").update(bytes).digest("hex")),
      ]),
    )
    .digest("hex");
  return {
    // Not the body: a form is written differently each time it is sent.
    content,
    start: (onProgress) => {
      const known = videos.store.find(options.key);
      if (!known) {
        return askFlowVideo(jobs, project, videos, options, content, onProgress);
      }
      if (known.content !== content) {
        throw new ApiError("request_id_used", "This request id was used for another video.");
      }
      return replay(videos.store, options.key, known);
    },
  };
};
