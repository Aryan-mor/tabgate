import type { AccountIssue } from "@packages/protocol/accounts";
import { MAX_PROBLEM_LENGTH } from "@packages/protocol/limits";
import type { PageSetback } from "../tabs/page-setback";
import { openBanner } from "./banner";
import { PageProblem, UsageLimitProblem } from "./page-problem";

interface Failure {
  accountIssue?: AccountIssue;
  /** What ended the job, for a site that tells more about it. */
  error: unknown;
  id: string;
  isWarning: boolean;
  problem: string;
}

interface PageJobOptions<Step extends string, Message> {
  /** What the banner says during each step. */
  bannerTexts: Record<Step, string>;
  /** Closing it stops the work. */
  port: chrome.runtime.Port;
  /** A warning that the site shows now. It counts more than whatever else went wrong. */
  readWarning: () => PageProblem | undefined;
  toFailed: (failure: Failure) => Message;
  toStep: (id: string, step: Step) => Message;
}

interface Work<Step, Message> {
  /** Says that something is about to be sent to the site, so the job must not run again. */
  commit: () => void;
  onStep: (step: Step) => void;
  send: (message: Message) => void;
  /** Updates the tab banner text without emitting a new protocol step. */
  showNotice: (text: string) => void;
  signal: AbortSignal;
}

interface PageJob<Step, Message> {
  /** Does the one job of this connection, with a banner in which the user can stop it. */
  run: (id: string, work: (tools: Work<Step, Message>) => Promise<void>) => Promise<void>;
  stop: () => void;
}

/**
 * A usage limit counts only when it ended the job, and no other warning shows. The background
 * worker passes `notOpen` on only after every account of the job was tried.
 */
const accountIssueOf = (cause: unknown, error: unknown): AccountIssue | undefined => {
  if (error instanceof PageProblem && error.setback === "wrongAccount") {
    return "notOpen";
  }
  return cause instanceof UsageLimitProblem && error instanceof UsageLimitProblem
    ? "usedUp"
    : undefined;
};

/** What a job in a page needs, whatever the site is. */
export const createPageJob = <Step extends string, Message>({
  bannerTexts,
  port,
  readWarning,
  toFailed,
  toStep,
}: PageJobOptions<Step, Message>): PageJob<Step, Message> => {
  const stopping = new AbortController();
  const { signal } = stopping;

  const stop = (): void => {
    stopping.abort();
  };

  const send = (message: Message): void => {
    if (!signal.aborted) {
      port.postMessage(message);
    }
  };

  let isCommitted = false;

  const commit = (): void => {
    isCommitted = true;
  };

  const askForRetry = (error: unknown): void => {
    const setback = error instanceof PageProblem ? error.setback : "stuck";
    if (!isCommitted && setback !== null && !signal.aborted) {
      port.postMessage({ setback, type: "setback" } satisfies PageSetback);
    }
  };

  const fail = (id: string, cause: unknown): void => {
    const error = readWarning() ?? cause;
    askForRetry(error);
    const problem = error instanceof Error ? error.message : String(error);
    const accountIssue = accountIssueOf(cause, error);
    send(
      toFailed({
        ...(accountIssue && { accountIssue }),
        error,
        id,
        isWarning: error instanceof PageProblem && error.isWarning,
        problem: problem.slice(0, MAX_PROBLEM_LENGTH),
      }),
    );
  };

  port.onDisconnect.addListener(stop);

  return {
    run: async (id, work) => {
      const banner = openBanner(() => {
        fail(id, new PageProblem("You stopped it in Chrome.", false, null));
        stop();
      });
      const onStep = (step: Step): void => {
        banner.show(bannerTexts[step]);
        send(toStep(id, step));
      };
      try {
        await work({ commit, onStep, send, showNotice: banner.show, signal });
      } catch (error) {
        fail(id, error);
      } finally {
        stop();
        banner.remove();
      }
    },
    stop,
  };
};
