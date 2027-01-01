import { VIDEO_SETTINGS } from "@packages/protocol/videos";
import { findAll, findOne, isTrueSoon, pause, textOf, waitFor } from "../../../page/dom";
import { PageProblem } from "../../../page/page-problem";
import { missing, need } from "../flow-site";
import { SELECTORS } from "../selectors";
import { choose, readCost, toggleSettings } from "../settings";

const TIMEOUT_MS = 5000;

const isModelChosen = (): boolean =>
  findOne(SELECTORS.modelMenu)?.textContent.includes(VIDEO_SETTINGS.model) === true;

const chooseModel = async (signal: AbortSignal): Promise<void> => {
  if (isModelChosen()) {
    return;
  }
  await pause(signal);
  need(SELECTORS.modelMenu, "the video model").click();
  const findOption = (): HTMLElement | undefined =>
    findAll(SELECTORS.modelOption).find((option) => textOf(option).includes(VIDEO_SETTINGS.model));
  await waitFor(findOption, TIMEOUT_MS, signal);
  await pause(signal);
  findOption()?.click();
  if (!(await isTrueSoon(isModelChosen, TIMEOUT_MS, signal))) {
    throw missing(`the model ${VIDEO_SETTINGS.model}`);
  }
};

/** What the button of the settings has to show, so that no other video gets paid for. */
const summaryParts = ["Video", `${VIDEO_SETTINGS.seconds}s`, "x1"];

export const checkVideoSummary = async (signal: AbortSignal): Promise<void> => {
  const isShown = (): boolean => {
    const summary = findOne(SELECTORS.settings)?.textContent ?? "";
    return summaryParts.every((part) => summary.includes(part));
  };
  if (!(await isTrueSoon(isShown, TIMEOUT_MS, signal))) {
    throw new PageProblem(
      `Flow is not set to one video of ${VIDEO_SETTINGS.seconds} seconds, so tabgate stopped.`,
    );
  }
};

/** Sets Flow to frames to video and returns the credits that Flow says one video costs. */
export const applyVideoSettings = async (signal: AbortSignal): Promise<number> => {
  await toggleSettings(true, signal);
  await choose("Video", (text) => text.endsWith("Video"), signal, SELECTORS.modeChoice);
  await choose("Frames", (text) => text.endsWith("Frames"), signal, SELECTORS.videoTypeChoice);
  await choose(
    VIDEO_SETTINGS.shape,
    (text) => text.endsWith(VIDEO_SETTINGS.shape),
    signal,
    SELECTORS.videoRatioChoice,
  );
  await chooseModel(signal);
  await toggleSettings(true, signal);
  await choose("x1", (text) => text === "x1", signal);
  const cost = await waitFor(readCost, TIMEOUT_MS, signal);
  if (cost === undefined) {
    throw missing("the price of the video");
  }
  await toggleSettings(false, signal);
  await checkVideoSummary(signal);
  return Number(cost);
};
