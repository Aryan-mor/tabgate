import { findAll, textOf } from "../../../page/dom";
import { PageProblem } from "../../../page/page-problem";
import { findWarning } from "../../../page/warnings";
import { SELECTORS } from "../selectors";
import { FlowProblem, readFailure } from "./flow-problem";

const textParts = (node: Node): string[] => {
  if (node instanceof Element) {
    return node.matches(SELECTORS.decoration) ? [] : [...node.childNodes].flatMap(textParts);
  }
  return [node.textContent?.trim() ?? ""];
};

/** The message of a toast, without its buttons and icons. */
const messageOf = (element: Element): string => textParts(element).filter(Boolean).join(" ");

const toWarning = (text: string): PageProblem => new PageProblem(`Flow says: ${text}`, true);

/** The failure in the words of Flow. A warning of Flow locks it until the person looked. */
export const toFlowProblem = (text: string, otherwise?: "failed"): PageProblem | undefined => {
  if (findWarning([text]) !== undefined) {
    return toWarning(text);
  }
  const code = readFailure(text) ?? otherwise;
  return code && new FlowProblem(code, `Flow says: ${text}`);
};

/** The text of the error tile in this grid tile. */
export const errorTextOf = (tile: Element): string => {
  const text = findAll(SELECTORS.errorText, tile).map(textOf).filter(Boolean).join(" ");
  if (text) {
    return text;
  }
  const [errorTile] = findAll(SELECTORS.errorTile, tile);
  return errorTile ? messageOf(errorTile) : "Flow could not make the video.";
};

export interface ToastWatch {
  /** Throws when a toast that came since says that something failed. */
  check: () => void;
  /** What other toasts said, for an error that has nothing better to tell. */
  others: () => readonly string[];
}

/** Follows the toasts that appear from now on. */
export const watchToasts = (): ToastWatch => {
  const seen = new WeakSet(findAll(SELECTORS.toast));
  const others: string[] = [];
  return {
    check: () => {
      for (const toast of findAll(SELECTORS.toast)) {
        const text = messageOf(toast);
        if (seen.has(toast) || !text) {
          continue;
        }
        seen.add(toast);
        const problem = toFlowProblem(text);
        if (problem) {
          throw problem;
        }
        others.push(text);
      }
    },
    others: () => others,
  };
};
