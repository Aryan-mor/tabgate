import type { PictureFile } from "@packages/protocol/files";
import { isTrueSoon, pause } from "../../../page/dom";
import { PageProblem } from "../../../page/page-problem";
import { withoutSpaces } from "../../../page/write-text";
import { loadedReferences, pasteFile, promptBox } from "../composer";
import { findGenerateCandidates } from "../find-button";
import { referenceName } from "../reference-name";
import type { ToastWatch } from "./flow-says";

const UPLOAD_TIMEOUT_MS = 60_000;
const CHANGE_TIMEOUT_MS = 5000;
const FRAME_NAMES = ["start", "end"] as const;

/** In frames mode, Flow takes the first pasted picture as the start and the second as the end. */
export const addFrames = async (
  frames: readonly PictureFile[],
  toasts: ToastWatch,
  signal: AbortSignal,
): Promise<void> => {
  for (const [index, frame] of frames.entries()) {
    const name = await referenceName(frame);
    await pause(signal);
    pasteFile(frame, name);
    const isAdded = (): boolean => {
      toasts.check();
      return loadedReferences() === index + 1;
    };
    if (!(await isTrueSoon(isAdded, UPLOAD_TIMEOUT_MS, signal))) {
      throw new PageProblem(`Flow did not take the ${FRAME_NAMES[index] ?? "next"} frame.`);
    }
  }
};

/** The last look before the button is pressed. */
export const checkVideoComposer = async (
  prompt: string,
  frames: number,
  signal: AbortSignal,
): Promise<void> => {
  const isReady = (): boolean =>
    findGenerateCandidates().length > 0 &&
    loadedReferences() === frames &&
    withoutSpaces(promptBox().textContent) === withoutSpaces(prompt);
  if (!(await isTrueSoon(isReady, CHANGE_TIMEOUT_MS, signal))) {
    throw new PageProblem("Flow changed the prompt or its frames while they were added.");
  }
};
