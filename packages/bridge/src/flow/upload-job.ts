import type { AccountIssue } from "@packages/protocol/accounts";
import { splitFile, type BinaryFile } from "@packages/protocol/files";
import type { JobOrder, JobReport } from "@packages/protocol/jobs";
import type { ChromeJob, JobDoor, Refusal, RefusalReason } from "../extension-link/chrome-jobs";
import { toProblem, type Problem } from "../problem";

/** The orders could not be sent, so the job is over. */
export type SendFailure = Problem & { error: unknown };

export interface UploadJob {
  /** Only these of the allowed accounts. */
  accounts: readonly string[] | undefined;
  /**
   * Flow could not use the account of the job. True starts it again with another one, so it is only
   * true when nothing can have been made. The caller then also forgets what the job reported.
   */
  onAccountRefused: () => boolean;
  onLost: () => void;
  onRefused: (problem: string, reason: RefusalReason) => void;
  onReport: (report: JobReport) => void;
  /** For a job that had to wait, or that was started again. */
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

const accountIssueOf = (report: JobReport): AccountIssue | undefined =>
  report.type === "pictureFailed" || report.type === "videoFailed"
    ? report.accountIssue
    : undefined;

/** A job in Flow that starts with files to upload. Never runs a hook before it returns. */
export const startUploadJob = (
  chrome: JobDoor,
  {
    accounts,
    onAccountRefused,
    onLost,
    onRefused,
    onReport,
    onSendFailed,
    onTurn,
    send,
    stopOrder,
  }: UploadJob,
): Refusal | SendFailure | StartedUploadJob => {
  /** The job that runs or waits now, which is a new one after an account was refused. */
  let current: ChromeJob | undefined;
  const skipped: string[] = [];

  const end = (): void => {
    current?.end();
  };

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

  const takeTurn = (job: ChromeJob): void => {
    current = job;
    onTurn();
    const failed = trySend(job);
    if (failed) {
      onSendFailed(failed);
    }
  };

  const launch = (): ReturnType<JobDoor["start"]> =>
    chrome.start(
      {
        onLost,
        onReport: (report) => {
          if (!startedAgain(report)) {
            onReport(report);
          }
        },
      },
      {
        accounts,
        onRefused: (problem, reason) => {
          end();
          onRefused(problem, reason);
        },
        onTurn: takeTurn,
        site: "flow",
        skipped: [...skipped],
      },
    );

  /** True when the report was taken care of, by starting the job again with another account. */
  const startedAgain = (report: JobReport): boolean => {
    const issue = accountIssueOf(report);
    const account = current?.account;
    if (!issue || account === undefined || !onAccountRefused()) {
      return false;
    }
    if (issue === "notOpen") {
      skipped.push(account);
    }
    end();
    const next = launch();
    if (!next.ok) {
      // Any other refusal leaves the failure of the page as the better answer.
      if (next.reason !== "usedUp") {
        return false;
      }
      onRefused(next.problem, next.reason);
    } else if (next.isWaiting) {
      current = next.job;
    } else {
      takeTurn(next.job);
    }
    return true;
  };

  const started = launch();
  if (!started.ok) {
    return started;
  }
  const { isWaiting, job } = started;
  current = job;
  const failed = isWaiting ? undefined : trySend(job);
  if (failed) {
    return failed;
  }
  return {
    end,
    isWaiting,
    ok: true,
    stop: () => {
      current?.send(stopOrder(current.id));
      end();
    },
  };
};
