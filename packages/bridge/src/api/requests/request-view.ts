import type { JobProgress, Outcome } from "../run";
import type { KeptRequest } from "./request-book";

const STEPS = {
  answering: "answering",
  inLine: "in_line",
  making: "making",
  opening: "opening",
  preparing: "preparing",
  saving: "saving",
  waitingForPress: "waiting_for_press",
  waitingForRetry: "waiting_for_retry",
} as const satisfies Record<JobProgress["step"], string>;

const statusOf = (outcome: Outcome | undefined, { step }: JobProgress): string => {
  if (!outcome) {
    return step === "inLine" ? "waiting" : "working";
  }
  if (outcome.ok) {
    return "done";
  }
  return outcome.error.code === "request_stopped" ? "cancelled" : "failed";
};

/** A request as `/tabgate/v1/requests` shows it. */
export const requestView = ({ createdAt, id, outcome, revision, run }: KeptRequest): object => {
  const progress = run.progress();
  const result = outcome();
  const isChat = progress.kind === "message";
  return {
    createdAt,
    error: result && !result.ok ? result.error.body : null,
    flowProject: isChat ? null : run.opened(),
    geminiChat: isChat ? run.opened() : null,
    id,
    kind: isChat ? "chat" : progress.kind,
    object: "tabgate.request",
    revision: revision(),
    sent: run.isSent(),
    status: statusOf(result, progress),
    step: STEPS[progress.step],
  };
};
