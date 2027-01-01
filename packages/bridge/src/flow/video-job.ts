import { toFileInfo, type PictureFile, type VideoFile } from "@packages/protocol/files";
import type { FlowProjectChoice, FlowProjectPath } from "@packages/protocol/flow-project";
import type { JobReport } from "@packages/protocol/jobs";
import { VIDEO_JOB_TIMEOUT_MS } from "@packages/protocol/limits";
import type {
  VideoFailure,
  VideoMediaType,
  VideoRequest,
  VideoStep,
} from "@packages/protocol/videos";
import type { JobDoor, Refusal, RefusalReason } from "../extension-link/chrome-jobs";
import { createFileReceiver } from "./file-receiver";
import { sendWithFiles, startUploadJob, type SendFailure } from "./upload-job";

const INTERRUPTED =
  "The connection to Chrome was lost. Look in Flow before you try again, because the video may be there and may have used credits.";
const TIMED_OUT =
  "Flow did not finish the video in time. Look in Flow before you try again, because the video may be there and may have used credits.";

export interface FlowVideo {
  /** Only these of the allowed accounts. */
  accounts?: readonly string[] | undefined;
  /**
   * Runs right before the order is sent, again for another account. Throws when it must not be sent.
   */
  claim: () => void;
  /** Asked when it is the job's turn, as for a picture. */
  flowProject: (account: string | undefined) => FlowProjectChoice | undefined;
  /** The start frame, then the end frame when there is one. */
  frames: readonly PictureFile[];
  request: VideoRequest;
  timeoutMs?: number | undefined;
}

export interface VideoFailed {
  /** `lost` means the connection to Chrome was lost. */
  code: VideoFailure | "lost";
  /** What made the order impossible to send. */
  error?: unknown;
  isWarning: boolean;
  problem: string;
  /** With a reason, the job never started, so nothing was sent. */
  reason?: RefusalReason;
}

export interface VideoHooks {
  /** True lets another account make the video. Only when it was certainly not paid for. */
  onAccountRefused: () => boolean;
  onFailed: (failed: VideoFailed) => void;
  onFile: (file: VideoFile) => void;
  /** Runs with the project that Flow really opened. */
  onOpened: (path: FlowProjectPath, account: string | undefined) => void;
  onStep: (step: VideoStep, credits?: number) => void;
}

/**
 * Has Google Flow make one video through the Chrome extension. Like a picture job, but it gives up
 * after a while, and the caller decides what may be sent at all.
 */
export const startVideoJob = (
  chrome: JobDoor,
  { accounts, claim, flowProject, frames, request, timeoutMs = VIDEO_JOB_TIMEOUT_MS }: FlowVideo,
  hooks: VideoHooks,
): Refusal | SendFailure | { ok: true; step: VideoStep | "inLine"; stop: () => void } => {
  let end = (): void => undefined;
  let stop = (): void => undefined;
  let watchdog: NodeJS.Timeout | undefined;
  let account: string | undefined;

  const finish = (): void => {
    clearTimeout(watchdog);
    end();
  };

  const fail = (failed: VideoFailed): void => {
    finish();
    hooks.onFailed(failed);
  };

  const receiver = createFileReceiver<VideoMediaType>((file) => {
    finish();
    hooks.onFile(file);
  });

  const receive = (report: JobReport): void => {
    switch (report.type) {
      case "filePart": {
        receiver.add(report.data);
        return;
      }
      case "videoProjectOpened": {
        hooks.onOpened(report.path, account);
        return;
      }
      case "videoFailed": {
        fail(report);
        return;
      }
      case "videoFile": {
        receiver.announce(report.file);
        hooks.onStep("saving");
        return;
      }
      case "videoStep": {
        hooks.onStep(report.step, report.credits);
        return;
      }
      case "chatAnswerPart":
      case "chatFailed":
      case "chatOpened":
      case "chatStep":
      case "flowProjectOpened":
      case "pictureFailed":
      case "pictureFile":
      case "pictureStep": {
        throw new Error(`Unexpected report: ${report.type}`);
      }
    }
  };

  const giveUp = (): void => {
    stop();
    fail({ code: "timeout", isWarning: false, problem: TIMED_OUT });
  };

  const started = startUploadJob(chrome, {
    accounts,
    onAccountRefused: () => {
      if (!hooks.onAccountRefused()) {
        return false;
      }
      // The next account gets the whole time again.
      clearTimeout(watchdog);
      return true;
    },
    onLost: () => {
      fail({ code: "lost", isWarning: false, problem: INTERRUPTED });
    },
    onRefused: (problem, reason) => {
      fail({ code: "page", isWarning: reason === "warning", problem, reason });
    },
    onReport: receive,
    onSendFailed: ({ error, problem }) => {
      fail({ code: "page", error, isWarning: false, problem });
    },
    onTurn: () => {
      hooks.onStep("opening");
    },
    send: (job) => {
      claim();
      account = job.account;
      sendWithFiles(
        job,
        {
          flowProject: flowProject(account),
          frames: frames.map(toFileInfo),
          id: job.id,
          request,
          type: "videoStart",
        },
        frames,
      );
      stop = () => {
        job.send({ id: job.id, type: "videoStop" });
      };
      watchdog = setTimeout(giveUp, timeoutMs).unref();
    },
    stopOrder: (id) => ({ id, type: "videoStop" }),
  });
  if (!started.ok) {
    return started;
  }
  end = started.end;
  return {
    ok: true,
    step: started.isWaiting ? "inLine" : "opening",
    stop: () => {
      clearTimeout(watchdog);
      started.stop();
    },
  };
};
