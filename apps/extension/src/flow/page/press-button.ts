import { isTrueSoon, wait } from "../../page/dom";
import { withoutSpaces } from "../../page/write-text";
import { clickResultSchema, type DebuggerRequest } from "../flow-messages";
import {
  activePromptBox,
  describeButton,
  findGenerateCandidates,
  findRetryCandidates,
  hitPoint,
} from "./find-button";

const SCROLL_SETTLE_MS = 100;
/** For Chrome's bar about the debugger to take its place. */
const BAR_SETTLE_MS = 700;
const CLICK_SEEN_MS = 1000;
const MISSING_WAIT_MS = 300;
const CTRL_MODIFIER = 2;

export type PressStrategy =
  | "debugger-button-enter"
  | "debugger-click"
  | "debugger-click-nearest"
  | "debugger-ctrl-enter"
  | "script-click";

interface AskResult {
  error?: string;
  ok: boolean;
}

const ask = async (request: DebuggerRequest): Promise<AskResult> => {
  try {
    const answer: unknown = await chrome.runtime.sendMessage(request);
    const parsed = clickResultSchema.safeParse(answer);
    if (!parsed.success) {
      return { error: "Invalid response from background worker.", ok: false };
    }
    return parsed.data;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), ok: false };
  }
};

const scrollIntoView = (element: HTMLElement, block: ScrollLogicalPosition): void => {
  element.scrollIntoView({ behavior: "instant", block, inline: block });
};

/** Measures only once the debugger's bar is there, or the click would land beside the button. */
const clickButtonForReal = async (
  button: HTMLElement,
  block: ScrollLogicalPosition,
): Promise<AttemptOutcome> => {
  const held = await ask({ type: "holdDebugger" });
  if (!held.ok) {
    return { ok: false, reason: held.error ?? "holdDebugger failed" };
  }
  await wait(BAR_SETTLE_MS);
  scrollIntoView(button, block);
  await wait(SCROLL_SETTLE_MS);
  const point = hitPoint(button);
  if (!point) {
    await ask({ type: "releaseDebugger" });
    return { ok: false, reason: `no unobstructed point (${describeButton(button)})` };
  }
  const clicked = await ask({ type: "clickAt", ...point });
  return clicked.ok ? { ok: true } : { ok: false, reason: clicked.error ?? "clickAt failed" };
};

const focusAndPressEnter = async (
  element: HTMLElement,
  modifiers: number,
): Promise<AttemptOutcome> => {
  const held = await ask({ type: "holdDebugger" });
  if (!held.ok) {
    return { ok: false, reason: held.error ?? "holdDebugger failed" };
  }
  await wait(BAR_SETTLE_MS);
  scrollIntoView(element, "nearest");
  await wait(SCROLL_SETTLE_MS);
  element.focus();
  if (document.activeElement !== element) {
    await ask({ type: "releaseDebugger" });
    return { ok: false, reason: "element did not take focus" };
  }
  const pressed = await ask({ key: "Enter", modifiers, type: "pressKey" });
  return pressed.ok ? { ok: true } : { ok: false, reason: pressed.error ?? "pressKey failed" };
};

export interface PressOptions {
  /** Called before each strategy, e.g. to return to the project if a click opened a picture. */
  beforeAttempt?: () => Promise<void>;
  /** How many trusted starts the page saw so far. */
  countStarts: () => number;
  /** Called with each button before pressing so start detection recognizes fallback buttons. */
  onCandidate?: (button: HTMLButtonElement) => void;
  /** Called when a keyboard submit caused Flow to react without firing a button click. */
  onStart?: () => void;
  signal: AbortSignal;
}

export interface PressOutcome {
  ok: boolean;
  strategy?: PressStrategy;
}

type AttemptOutcome = { ok: true } | { ok: false; reason: string };

const GENERATE_STRATEGIES: readonly PressStrategy[] = [
  "debugger-click",
  "debugger-click-nearest",
  "debugger-button-enter",
  "debugger-ctrl-enter",
  "script-click",
];

const RETRY_STRATEGIES: readonly PressStrategy[] = [
  "debugger-click",
  "debugger-click-nearest",
  "debugger-button-enter",
  "script-click",
];

const runStrategy = async (
  strategy: PressStrategy,
  getCandidates: () => HTMLButtonElement[],
  onCandidate: ((button: HTMLButtonElement) => void) | undefined,
): Promise<AttemptOutcome> => {
  if (strategy === "debugger-ctrl-enter") {
    const prompt = activePromptBox();
    if (!prompt) {
      return { ok: false, reason: "prompt box missing" };
    }
    return focusAndPressEnter(prompt, CTRL_MODIFIER);
  }
  const candidates = getCandidates();
  const button = candidates[0];
  if (!button) {
    return { ok: false, reason: "button missing" };
  }
  onCandidate?.(button);
  switch (strategy) {
    case "debugger-click": {
      return clickButtonForReal(button, "center");
    }
    case "debugger-click-nearest": {
      return clickButtonForReal(button, "nearest");
    }
    case "debugger-button-enter": {
      return focusAndPressEnter(button, 0);
    }
    case "script-click": {
      button.click();
      return { ok: true };
    }
  }
};

/**
 * Tries pressing strategies in order, stopping as soon as the page sees a trusted start so a
 * picture is never started twice. Logs each failure and the strategy that worked.
 */
export const pressWithStrategies = async (
  label: "Generate" | "Retry",
  strategies: readonly PressStrategy[],
  getCandidates: () => HTMLButtonElement[],
  { beforeAttempt, countStarts, onCandidate, onStart, signal }: PressOptions,
): Promise<PressOutcome> => {
  const before = countStarts();
  const isSeen = (): boolean => countStarts() > before;

  for (const strategy of strategies) {
    signal.throwIfAborted();
    if (isSeen()) {
      return { ok: true };
    }
    await beforeAttempt?.();
    if (isSeen()) {
      return { ok: true };
    }
    const promptBefore =
      strategy === "debugger-ctrl-enter" ? withoutSpaces(activePromptBox()?.textContent ?? "") : "";
    const result = await runStrategy(strategy, getCandidates, onCandidate);
    if (!result.ok) {
      console.warn(`[tabgate] Flow ${label} strategy ${strategy} failed: ${result.reason}`);
      if (result.reason === "button missing") {
        await wait(MISSING_WAIT_MS);
      }
      continue;
    }
    if (strategy === "debugger-ctrl-enter") {
      // Only treat Ctrl+Enter as submitted if Flow actually cleared the prompt or disabled Generate.
      const reacted = (): boolean => {
        if (isSeen()) {
          return true;
        }
        const promptNow = withoutSpaces(activePromptBox()?.textContent ?? "");
        return (promptBefore !== "" && promptNow === "") || findGenerateCandidates().length === 0;
      };
      if (await isTrueSoon(reacted, CLICK_SEEN_MS, signal)) {
        if (!isSeen()) {
          onStart?.();
        }
        console.info(`[tabgate] Flow ${label} pressed using ${strategy}`);
        return { ok: true, strategy };
      }
      console.warn(`[tabgate] Flow ${label} strategy ${strategy} was not seen by the page`);
      continue;
    }
    // A plain script click is untrusted so wait only briefly in case a trusted listener reacts.
    const waitMs = strategy === "script-click" ? MISSING_WAIT_MS : CLICK_SEEN_MS;
    if (await isTrueSoon(isSeen, waitMs, signal)) {
      console.info(`[tabgate] Flow ${label} pressed using ${strategy}`);
      return { ok: true, strategy };
    }
    console.warn(`[tabgate] Flow ${label} strategy ${strategy} was not seen by the page`);
  }
  return { ok: isSeen() };
};

export const pressGenerate = (options: PressOptions): Promise<PressOutcome> =>
  pressWithStrategies("Generate", GENERATE_STRATEGIES, findGenerateCandidates, options);

export const pressRetry = (options: PressOptions): Promise<PressOutcome> =>
  pressWithStrategies("Retry", RETRY_STRATEGIES, findRetryCandidates, options);
