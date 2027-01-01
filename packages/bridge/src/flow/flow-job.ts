import { toFileInfo, type PictureFile } from "@packages/protocol/files";
import type { FlowProjectChoice, FlowProjectPath } from "@packages/protocol/flow-project";
import type { JobReport } from "@packages/protocol/jobs";
import type { PictureMediaType, PictureStep } from "@packages/protocol/picture-options";
import type { PictureRequest } from "@packages/protocol/pictures";
import type { JobDoor, Refusal, RefusalReason } from "../extension-link/chrome-jobs";
import type { Problem } from "../problem";
import { createFileReceiver } from "./file-receiver";
import { sendWithFiles, startUploadJob } from "./upload-job";

const INTERRUPTED =
  "The connection to Chrome was lost. Look in Flow before you try again, because the picture may be there.";

export interface FlowPicture {
  /** Only these of the allowed accounts. */
  accounts?: readonly string[] | undefined;
  /**
   * Asked when it is the job's turn, because a job before it can have made the project. A project
   * belongs to the account that is named. Without one, Flow uses the extension's own test project.
   */
  flowProject: (account: string | undefined) => FlowProjectChoice | undefined;
  references: readonly PictureFile[];
  request: PictureRequest;
}

export interface FlowHooks {
  /** True lets another account make the picture. See `UploadJob`. */
  onAccountRefused: () => boolean;
  /** With a reason, the job never started, so nothing was sent. */
  onFailed: (problem: string, isWarning?: boolean, reason?: RefusalReason) => void;
  onFile: (file: PictureFile) => void;
  /** Runs with the project that Flow really opened. */
  onOpened: (path: FlowProjectPath, account: string | undefined) => void;
  onStep: (step: PictureStep) => void;
}

/**
 * Has Google Flow make one picture through the Chrome extension. The job can have to wait for its
 * turn. It ends as soon as the picture or a failure arrived, before the hook runs. Never runs a
 * hook before it returns.
 */
export const startFlowJob = (
  chrome: JobDoor,
  { accounts, flowProject, references, request }: FlowPicture,
  hooks: FlowHooks,
): Problem | Refusal | { ok: true; step: PictureStep | "inLine"; stop: () => void } => {
  let end = (): void => undefined;
  let account: string | undefined;

  const fail = (problem: string, isWarning = false): void => {
    end();
    hooks.onFailed(problem, isWarning);
  };

  const receiver = createFileReceiver<PictureMediaType>((file) => {
    end();
    hooks.onFile(file);
  });

  const receive = (report: JobReport): void => {
    switch (report.type) {
      case "filePart": {
        receiver.add(report.data);
        return;
      }
      case "flowProjectOpened": {
        hooks.onOpened(report.path, account);
        return;
      }
      case "pictureFailed": {
        fail(report.problem, report.isWarning);
        return;
      }
      case "pictureFile": {
        receiver.announce(report.file);
        hooks.onStep("saving");
        return;
      }
      case "pictureStep": {
        hooks.onStep(report.step);
        return;
      }
      case "chatAnswerPart":
      case "chatFailed":
      case "chatOpened":
      case "chatStep":
      case "videoFailed":
      case "videoFile":
      case "videoProjectOpened":
      case "videoStep": {
        throw new Error(`Unexpected report: ${report.type}`);
      }
    }
  };

  const started = startUploadJob(chrome, {
    accounts,
    onAccountRefused: hooks.onAccountRefused,
    onLost: () => {
      fail(INTERRUPTED);
    },
    onRefused: (problem, reason) => {
      hooks.onFailed(problem, reason === "warning", reason);
    },
    onReport: receive,
    onSendFailed: ({ problem }) => {
      hooks.onFailed(problem);
    },
    onTurn: () => {
      hooks.onStep("opening");
    },
    send: (job) => {
      account = job.account;
      sendWithFiles(
        job,
        {
          flowProject: flowProject(account),
          id: job.id,
          references: references.map(toFileInfo),
          request,
          type: "pictureStart",
        },
        references,
      );
    },
    stopOrder: (id) => ({ id, type: "pictureStop" }),
  });
  if (!started.ok) {
    return started;
  }
  end = started.end;
  return { ok: true, step: started.isWaiting ? "inLine" : "opening", stop: started.stop };
};
