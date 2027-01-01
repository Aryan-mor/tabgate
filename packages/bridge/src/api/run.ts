import type { ChatStep } from "@packages/protocol/chat-steps";
import type { PictureStep } from "@packages/protocol/picture-options";
import type { VideoStep } from "@packages/protocol/videos";
import type { RefusalReason } from "../extension-link/chrome-jobs";
import type { Problem } from "../problem";
import { ApiError, toApiError, type ApiErrorCode } from "./api-error";
import type { SseEvent } from "./sse";

/** What the caller gets when the job worked. */
export interface Reply {
  body: unknown;
  events: readonly SseEvent[];
}

export type Outcome = { error: ApiError; ok: false } | { ok: true; reply: Reply };

/** How far a job is. */
export type JobProgress =
  | { kind: "message"; step: ChatStep | "inLine" }
  | { kind: "picture"; step: PictureStep | "inLine" }
  | { kind: "video"; step: VideoStep | "inLine" };

/** One job that was asked for over the API. */
export interface Run {
  /** Stops the job. A caller that left does this only while nothing was sent. */
  cancel: () => void;
  /** Whether the site may have the message or the picture, so that it must not be sent again. */
  isSent: () => boolean;
  /** The Flow project or Gemini chat that the site reported. */
  opened: () => string | null;
  /** Never rejects, because nobody may be waiting for it. */
  outcome: Promise<Outcome>;
  progress: () => JobProgress;
  /** Completes a waiting chat request with an answer pasted by the user. */
  submitAnswer?: (answer: string) => boolean;
  /** Resolves when a chat was reported. Only a message has it. */
  whenOpened?: Promise<unknown>;
}

/** A checked request that starts a job. */
export interface Plan {
  /** What makes two requests the same, when the body alone cannot tell. */
  content?: string;
  /** Sends the job. Throws when nothing was sent. */
  start: (onProgress: () => void) => Run;
  /** How a failure looks in the stream. Set only when the caller asked for a stream. */
  streamError?: ((error: ApiError) => SseEvent) | undefined;
}

const REFUSALS = {
  account: "account_not_allowed",
  busy: "line_full",
  lineFull: "line_full",
  offline: "extension_offline",
  usedUp: "accounts_used_up",
  warning: "site_warning",
} as const satisfies Record<RefusalReason, ApiErrorCode>;

export const failureCode = (
  isWarning: boolean,
  reason: RefusalReason | undefined,
): ApiErrorCode => {
  if (reason) {
    return REFUSALS[reason];
  }
  return isWarning ? "site_warning" : "page_failed";
};

/** For a job that could not even start. */
export const refusalError = (refused: Problem & { reason?: RefusalReason }): ApiError =>
  new ApiError(failureCode(false, refused.reason), refused.problem);

/** The outcome of a run, which the hooks of its job settle once. */
export const createOutcome = (
  onSettle: () => void = () => undefined,
): {
  fail: (code: ApiErrorCode, message: string) => void;
  outcome: Promise<Outcome>;
  succeed: (reply: () => Reply) => boolean;
} => {
  const { promise: outcome, resolve } = Promise.withResolvers<Outcome>();
  let isSettled = false;
  const settle = (result: Outcome): boolean => {
    if (isSettled) {
      return false;
    }
    isSettled = true;
    onSettle();
    resolve(result);
    return true;
  };
  return {
    fail: (code, message) => {
      settle({ error: new ApiError(code, message), ok: false });
    },
    outcome,
    // Never throws: a hook of a job that throws would close the connection to the extension.
    succeed: (reply) => {
      if (isSettled) {
        return false;
      }
      try {
        return settle({ ok: true, reply: reply() });
      } catch (error) {
        return settle({ error: toApiError(error), ok: false });
      }
    },
  };
};
