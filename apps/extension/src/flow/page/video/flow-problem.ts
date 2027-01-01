import type { VideoFailure } from "@packages/protocol/videos";
import { PageProblem } from "../../../page/page-problem";

const POLICY =
  /\bpolic(?:y|ies)\b|prominent|violat|guidelines|not allowed|sensitive|public figure|celebrit|\bminors?\b/i;
const QUOTA =
  /(?:not enough|n.t have enough|not have enough|insufficient|out of|no more|run out of).{0,30}credits?|\bquota\b|too many|limit.{0,40}(?:reached|exceeded)|(?:reached|exceeded).{0,40}limit/i;
const FAILURE =
  /fail|\berror\b|could ?n[o']t|unable|went wrong|not (?:been )?generated|try again|not supported|rejected/i;

/** Why Flow made no video, by what it says. Undefined for a message that is no failure. */
export const readFailure = (text: string): VideoFailure | undefined => {
  if (POLICY.test(text)) {
    return "policy";
  }
  if (QUOTA.test(text)) {
    return "quota";
  }
  return FAILURE.test(text) ? "failed" : undefined;
};

/** A failure that Flow itself showed, or a wait that took too long. The job is not tried again. */
export class FlowProblem extends PageProblem {
  readonly code: VideoFailure;

  constructor(code: VideoFailure, problem: string) {
    super(problem, false, null);
    this.code = code;
  }
}
