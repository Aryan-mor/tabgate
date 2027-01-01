import { clickElementWithDebugger } from "../../../page/debugger-client";
import { findGenerateCandidates } from "../find-button";
import { flowGeneratePageState, pressWithStrategies, type PressOptions } from "../press-button";

/**
 * Presses Flow's button at most once, because every press can cost credits. A press that did not
 * show is left to the person, never repeated.
 */
export const pressOnce = async (options: PressOptions): Promise<void> => {
  const [button] = findGenerateCandidates();
  if (!button) {
    // Only a click that was learned from the person is left.
    await pressWithStrategies("Generate", [], findGenerateCandidates, options, {
      goal: "flow_generate",
      pageState: flowGeneratePageState(),
    });
    return;
  }
  options.onCandidate?.(button);
  const clicked = await clickElementWithDebugger(button, "center");
  // Only while no input reached the page is another try safe.
  if (!clicked.ok && !clicked.sentInput && options.countStarts() === 0) {
    await clickElementWithDebugger(button, "nearest");
  }
};
