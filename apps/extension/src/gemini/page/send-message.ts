import { geminiChatPathSchema } from "@packages/protocol/chat";
import type {
  LearnedRecipe,
  RecipeGoal,
  RecipeIdentity,
  RecipePageState,
  RecipeSite,
} from "@packages/protocol/recipes";
import {
  clickElementWithDebugger,
  focusAndPressEnter,
  type AttemptOutcome,
} from "../../page/debugger-client";
import { findAll, isTrueSoon, isVisible, pause, wait, waitFor } from "../../page/dom";
import { PageProblem } from "../../page/page-problem";
import { toSitePath } from "../../page/site-path";
import {
  normalizeForCompare,
  pasteText,
  readEditorText,
  verifyPastedText,
  withoutSpaces,
  type TextCheckResult,
} from "../../page/write-text";
import { createClickLearner } from "../../recipes/learn-click";
import { findRecipeMatches } from "../../recipes/match-recipe";
import { askRecipes, sendRecipeOutcome, sendRecipeRecord } from "../../recipes/recipe-messages";
import { activePromptBox, findSendCandidates } from "./find-send";
import { need } from "./gemini-site";
import { checkSignedIn } from "./open-chat";
import { SELECTORS } from "./selectors";

const READY_TIMEOUT_MS = 5000;
const FALLBACK_INSERT_TIMEOUT_MS = 2500;
const STRATEGY_WAIT_MS = 2500;
const SENT_TIMEOUT_MS = 20_000;
const USER_PRESS_TIMEOUT_MS = 2 * 60 * 1000;
const USER_POLL_MS = 300;
const CTRL_MODIFIER = 2;
export const ASK_USER_SEND_TEXT =
  "tabgate could not send this. Please check the text and press Send yourself";
const CLIPBOARD_NOTICE_SUFFIX = ". The full message was copied to your clipboard.";

export type GeminiSendStrategy =
  "debugger-click" | "debugger-ctrl-enter" | "debugger-enter" | "learned-recipe" | "script-click";

const SEND_STRATEGIES: readonly GeminiSendStrategy[] = [
  "debugger-click",
  "debugger-ctrl-enter",
  "debugger-enter",
  "script-click",
];

interface SendSnapshot {
  promptText: string;
  queryCount: number;
  responseCount: number;
  stopVisible: boolean;
}

const promptBox = (): HTMLElement =>
  activePromptBox() ?? need(SELECTORS.promptBox, "the prompt box");

const editorText = (element: HTMLElement | undefined): string => readEditorText(element);

const isStopVisible = (): boolean => findAll(SELECTORS.stop).some((el) => isVisible(el));

const geminiPageState = (): RecipePageState =>
  geminiChatPathSchema.safeParse(toSitePath(location.pathname)).success ? "chat" : "default";

/** The message and its answer. The marker keeps older messages, which can load late, apart. */
export const findExchange = (marker: string): HTMLElement | null | undefined => {
  const wanted = normalizeForCompare(marker);
  return findAll(SELECTORS.query).find((query) =>
    normalizeForCompare(query.textContent).includes(wanted),
  )?.parentElement;
};

const snapshotSendState = (): SendSnapshot => ({
  promptText: withoutSpaces(editorText(activePromptBox())),
  queryCount: findAll(SELECTORS.query).length,
  responseCount: findAll(SELECTORS.response).length,
  stopVisible: isStopVisible(),
});

/** Checks whether Gemini visibly accepted the message so we never send twice. */
export const didSendStart = (before: SendSnapshot, marker: string): boolean => {
  if (findExchange(marker) !== undefined) {
    return true;
  }
  if (findAll(SELECTORS.query).length > before.queryCount) {
    return true;
  }
  if (findAll(SELECTORS.response).length > before.responseCount) {
    return true;
  }
  if (!before.stopVisible && isStopVisible()) {
    return true;
  }
  const currentPrompt = activePromptBox();
  if (currentPrompt !== undefined && before.promptText !== "") {
    return withoutSpaces(editorText(currentPrompt)) === "";
  }
  return false;
};

export interface SendMessageOptions {
  commit: () => void;
  getRecipes?: (
    site: RecipeSite,
    pageState: RecipePageState,
    goal: RecipeGoal,
  ) => Promise<LearnedRecipe[]>;
  onLearned?: (recipe: RecipeIdentity) => Promise<boolean>;
  onNotice?: (text: string) => void;
  onRecipeOutcome?: (id: string, ok: boolean) => Promise<boolean>;
  signal: AbortSignal;
}

const confirmExchange = async (marker: string, signal: AbortSignal): Promise<boolean> =>
  (await waitFor(() => findExchange(marker), SENT_TIMEOUT_MS, signal)) !== undefined;

const clickWithDebugger = async (element: HTMLElement): Promise<AttemptOutcome> => {
  const first = await clickElementWithDebugger(element, "center");
  if (first.ok || first.sentInput) {
    return first;
  }
  return clickElementWithDebugger(element, "nearest");
};

/**
 * Only marks the job committed once input may have been dispatched so a missing button or
 * unfocusable editor does not lock out safe fallbacks before anything could reach Google.
 */
const runStrategy = async (
  strategy: GeminiSendStrategy,
  markCommitted: () => void,
): Promise<AttemptOutcome> => {
  switch (strategy) {
    case "debugger-click": {
      const button = findSendCandidates()[0];
      if (!button) {
        return { ok: false, reason: "button missing" };
      }
      const result = await clickWithDebugger(button);
      if (result.ok || result.sentInput) {
        markCommitted();
      }
      return result;
    }
    case "debugger-ctrl-enter":
    case "debugger-enter": {
      const prompt = activePromptBox();
      if (!prompt) {
        return { ok: false, reason: "prompt box missing" };
      }
      const modifiers = strategy === "debugger-ctrl-enter" ? CTRL_MODIFIER : 0;
      const result = await focusAndPressEnter(prompt, modifiers);
      if (result.ok || result.sentInput) {
        markCommitted();
      }
      return result;
    }
    case "script-click": {
      const button = findSendCandidates()[0];
      if (!button) {
        return { ok: false, reason: "button missing" };
      }
      markCommitted();
      button.click();
      return { ok: true };
    }
    case "learned-recipe": {
      return { ok: false, reason: "handled separately" };
    }
  }
};

const tryLearnedRecipe = async (
  marker: string,
  before: SendSnapshot,
  pageState: RecipePageState,
  markCommitted: () => void,
  { getRecipes = askRecipes, onRecipeOutcome = sendRecipeOutcome, signal }: SendMessageOptions,
): Promise<boolean> => {
  if (didSendStart(before, marker)) {
    return true;
  }
  const recipes = await getRecipes("gemini", pageState, "gemini_send");
  if (recipes.length === 0) {
    return false;
  }
  signal.throwIfAborted();
  if (didSendStart(before, marker)) {
    return true;
  }
  const [best] = findRecipeMatches(recipes, {
    goal: "gemini_send",
    pageState,
    promptBox: activePromptBox(),
    site: "gemini",
  });
  if (!best) {
    return false;
  }
  const clicked = await clickWithDebugger(best.element);
  if (!clicked.ok && !clicked.sentInput) {
    console.warn(
      `[tabgate] Gemini Send learned recipe ${best.recipe.id} failed: ${clicked.reason}`,
    );
    await onRecipeOutcome(best.recipe.id, false);
    return false;
  }
  markCommitted();
  const started = await isTrueSoon(() => didSendStart(before, marker), STRATEGY_WAIT_MS, signal);
  if (!started) {
    console.warn(`[tabgate] Gemini Send learned recipe ${best.recipe.id} was not seen by the page`);
    await onRecipeOutcome(best.recipe.id, false);
    if (!clicked.ok && clicked.sentInput) {
      const appeared = await confirmExchange(marker, signal);
      if (!appeared) {
        throw new PageProblem(
          "tabgate pressed Send, but the message did not appear. Look in Gemini before you try again.",
        );
      }
      return true;
    }
    return false;
  }
  const appeared = await confirmExchange(marker, signal);
  await onRecipeOutcome(best.recipe.id, appeared);
  if (!appeared) {
    throw new PageProblem(
      "tabgate pressed Send, but the message did not appear. Look in Gemini before you try again.",
    );
  }
  console.info(`[tabgate] Gemini Send sent using learned recipe ${best.recipe.id}`);
  return true;
};

const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const tryFallbackInsert = async (
  box: HTMLElement,
  message: string,
  marker: string,
  signal: AbortSignal,
): Promise<TextCheckResult> => {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- fallback when Gemini ignores synthetic paste
  if (typeof document.execCommand === "function") {
    box.focus();
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- fallback when Gemini ignores synthetic paste
    document.execCommand("insertText", false, message);
    await isTrueSoon(
      () => verifyPastedText(editorText(activePromptBox()), message, { marker }).ok,
      FALLBACK_INSERT_TIMEOUT_MS,
      signal,
    );
  }
  return verifyPastedText(editorText(activePromptBox()), message, { marker });
};

const waitForUserSend = async (
  marker: string,
  pageState: RecipePageState,
  markCommitted: () => void,
  { onLearned = sendRecipeRecord, onNotice, signal }: SendMessageOptions,
  noticeText = ASK_USER_SEND_TEXT,
): Promise<boolean> => {
  const controller = new AbortController();
  const learner = createClickLearner({
    context: () => ({
      goal: "gemini_send",
      pageState,
      promptBox: activePromptBox(),
      site: "gemini",
    }),
    onLearned: (recipe) => {
      void onLearned(recipe);
    },
    signal: AbortSignal.any([signal, controller.signal]),
  });
  onNotice?.(noticeText);
  const deadline = Date.now() + USER_PRESS_TIMEOUT_MS;
  try {
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      if (findExchange(marker)) {
        markCommitted();
        learner.confirmEffect();
        console.info("[tabgate] Gemini Send sent by user click");
        return true;
      }
      await wait(USER_POLL_MS);
    }
    return false;
  } finally {
    controller.abort();
  }
};

const askUserAfterFailure = async (
  message: string,
  marker: string,
  reason: string,
  copyNeeded: boolean,
  options: SendMessageOptions,
  markCommitted: () => void,
): Promise<void> => {
  const copied = copyNeeded ? await copyToClipboard(message) : false;
  const noticeText = copied
    ? `${ASK_USER_SEND_TEXT}${CLIPBOARD_NOTICE_SUFFIX}`
    : ASK_USER_SEND_TEXT;
  if (await waitForUserSend(marker, geminiPageState(), markCommitted, options, noticeText)) {
    return;
  }
  throw new PageProblem(
    `tabgate could not send this in Gemini: ${reason}. Look in Gemini before you try again.`,
    false,
    null,
  );
};

/** Sends the message once. It is never sent again, because it may have arrived after all. */
export const sendMessage = async (
  prompt: string,
  marker: string,
  options: SendMessageOptions,
): Promise<void> => {
  const { commit, signal } = options;
  const message = `${marker}\n\n${prompt}`;
  let committed = false;
  const markCommitted = (): void => {
    if (!committed) {
      committed = true;
      commit();
    }
  };
  if (!activePromptBox()) {
    const reason = "the prompt box could not be found";
    console.warn(`[tabgate] Gemini prompt missing: ${reason}`);
    await askUserAfterFailure(message, marker, reason, true, options, markCommitted);
    return;
  }
  const pasted = await pasteText(promptBox, message, signal, { marker });
  let promptCheck = verifyPastedText(editorText(activePromptBox()), message, { marker });
  if (!pasted && !promptCheck.ok && promptCheck.actualLength === 0) {
    const box = activePromptBox();
    if (box) {
      promptCheck = await tryFallbackInsert(box, message, marker, signal);
    }
  }
  if (!promptCheck.ok) {
    const reason = promptCheck.reason ?? "the prompt text did not match what was pasted";
    console.warn(`[tabgate] Gemini prompt verification failed: ${reason}`);
    await askUserAfterFailure(message, marker, reason, true, options, markCommitted);
    return;
  }
  await pause(signal);
  const isReady = (): boolean =>
    findSendCandidates().length > 0 &&
    verifyPastedText(editorText(activePromptBox()), message, { marker }).ok;
  await isTrueSoon(isReady, READY_TIMEOUT_MS, signal);
  const afterWaitCheck = verifyPastedText(editorText(activePromptBox()), message, { marker });
  if (!afterWaitCheck.ok) {
    const reason = afterWaitCheck.reason ?? "the prompt text changed before sending";
    console.warn(`[tabgate] Gemini prompt verification failed after waiting: ${reason}`);
    await askUserAfterFailure(message, marker, reason, true, options, markCommitted);
    return;
  }
  // The Sign in button can appear after the prompt box.
  checkSignedIn();

  const before = snapshotSendState();
  for (const strategy of SEND_STRATEGIES) {
    signal.throwIfAborted();
    if (didSendStart(before, marker)) {
      if (!(await confirmExchange(marker, signal))) {
        throw new PageProblem(
          "tabgate pressed Send, but the message did not appear. Look in Gemini before you try again.",
        );
      }
      return;
    }
    const result = await runStrategy(strategy, markCommitted);
    if (!result.ok) {
      console.warn(`[tabgate] Gemini Send strategy ${strategy} failed: ${result.reason}`);
      if (!result.sentInput) {
        continue;
      }
    }
    if (await isTrueSoon(() => didSendStart(before, marker), STRATEGY_WAIT_MS, signal)) {
      console.info(`[tabgate] Gemini Send sent using ${strategy}`);
      if (!(await confirmExchange(marker, signal))) {
        throw new PageProblem(
          "tabgate pressed Send, but the message did not appear. Look in Gemini before you try again.",
        );
      }
      return;
    }
    console.warn(`[tabgate] Gemini Send strategy ${strategy} was not seen by the page`);
  }

  const pageState = geminiPageState();
  if (await tryLearnedRecipe(marker, before, pageState, markCommitted, options)) {
    return;
  }
  if (await waitForUserSend(marker, pageState, markCommitted, options)) {
    return;
  }
  throw new PageProblem(
    "tabgate could not send this in Gemini after trying Send, Ctrl+Enter, Enter, and waiting for you to press Send. Look in Gemini before you try again.",
    false,
    null,
  );
};
