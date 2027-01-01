import { splitFile, type BinaryFile } from "@packages/protocol/files";
import type { JobOrder, JobReport } from "@packages/protocol/jobs";
import type { ChromeJob, JobDoor, Refusal, RefusalReason } from "../extension-link/chrome-jobs";
import { toProblem, type Problem } from "../problem";

/** The orders could not be sent, so the job is over. */
export type SendFailure = Problem & { error: unknown };

export interface UploadJob {
  /** Only these of the allowed accounts. */
  accounts: readonly string[] | undefined;
  onLost: () => void;
  onRefused: (problem: string, reason: RefusalReason) => void;
  onReport: (report: JobReport) => void;
  /** For a job that had to wait. */
  onSendFailed: (failure: SendFailure) => void;
  /** The job waited, and now it is its turn. */
  onTurn: () => void;
  /** Sends the orders. Throws when nothing can be sent. */
  send: (job: ChromeJob) => void;
  stopOrder: (id: string) => JobOrder;
}

export interface StartedUploadJob {
  end: () => void;
  isWaiting: boolean;
  ok: true;
  stop: () => void;
}

/** Sends the order that starts a job, and after it the bytes of its files. */
export const sendWithFiles = (
  { id, send }: ChromeJob,
  start: JobOrder,
  files: readonly BinaryFile[],
): void => {
  send(start);
  for (const data of files.flatMap(splitFile)) {
    send({ data, id, type: "filePart" });
  }
};

/** A job in Flow that starts with files to upload. Never runs a hook before it returns. */
export const startUploadJob = (
  chrome: JobDoor,
  { accounts, onLost, onRefused, onReport, onSendFailed, onTurn, send, stopOrder }: UploadJob,
): Refusal | SendFailure | StartedUploadJob => {
  let end = (): void => undefined;

  const trySend = (job: ChromeJob): SendFailure | undefined => {
    try {
      send(job);
      return undefined;
    } catch (error) {
      // Nothing else can end this job, and it would block Chrome until the app restarts.
      end();
      return { ...toProblem(error), error };
    }
  };

  const started = chrome.start(
    { onLost, onReport },
    {
      accounts,
      onRefused: (problem, reason) => {
        end();
        onRefused(problem, reason);
      },
      onTurn: (job) => {
        onTurn();
        const failed = trySend(job);
        if (failed) {
          onSendFailed(failed);
        }
      },
      site: "flow",
    },
  );
  if (!started.ok) {
    return started;
  }
  const { isWaiting, job } = started;
  end = job.end;
  const failed = isWaiting ? undefined : trySend(job);
  if (failed) {
    return failed;
  }
  return {
    end,
    isWaiting,
    ok: true,
    stop: () => {
      job.send(stopOrder(job.id));
      job.end();
    },
  };
};
