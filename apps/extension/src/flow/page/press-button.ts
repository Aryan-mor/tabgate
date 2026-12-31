import type {
  LearnedRecipe,
  RecipeGoal,
  RecipePageState,
  RecipeSite,
} from "@packages/protocol/recipes";
import {
  clickElementWithDebugger,
  focusAndPressEnter,
  type AttemptOutcome,
} from "../../page/debugger-client";
import { isTrueSoon, wait } from "../../page/dom";
import { withoutSpaces } from "../../page/write-text";
import { findRecipeMatches } from "../../recipes/match-recipe";
import { askRecipes, sendRecipeOutcome } from "../../recipes/recipe-messages";
import { activePromptBox, findGenerateCandidates, findRetryCandidates } from "./find-button";
import { SELECTORS } from "./selectors";

const CLICK_SEEN_MS = 1000;
const MISSING_WAIT_MS = 300;
const CTRL_MODIFIER = 2;

export type PressStrategy =
  | "debugger-button-enter"
  | "debugger-click"
  | "debugger-click-nearest"
  | "debugger-ctrl-enter"
  | "learned-recipe"
  | "script-click";

export interface RecipeHooks {
  getRecipes?: (
    site: RecipeSite,
    pageState: RecipePageState,
    goal: RecipeGoal,
  ) => Promise<LearnedRecipe[]>;
  onRecipeOutcome?: (id: string, ok: boolean) => Promise<boolean>;
}

export interface PressOptions extends RecipeHooks {
  /** Called before each strategy, e.g. to return to the project if a click opened a picture. */
  beforeAttempt?: () => Promise<void>;
  /** How many trusted starts the page saw so far. */
  countStarts: () => number;
  /** Called with each element before pressing so start detection recognizes fallback/learned controls. */
  onCandidate?: (element: HTMLElement) => void;
  /** Called when a keyboard submit caused Flow to react without firing a button click. */
  onStart?: () => void;
  signal: AbortSignal;
}

export interface PressOutcome {
  ok: boolean;
  recipeId?: string;
  strategy?: PressStrategy;
}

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
  onCandidate: ((element: HTMLElement) => void) | undefined,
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
      return clickElementWithDebugger(button, "center");
    }
    case "debugger-click-nearest": {
      return clickElementWithDebugger(button, "nearest");
    }
    case "debugger-button-enter": {
      return focusAndPressEnter(button, 0);
    }
    case "learned-recipe": {
      return { ok: false, reason: "handled separately" };
    }
    case "script-click": {
      button.click();
      return { ok: true };
    }
  }
};

export const flowGeneratePageState = (): RecipePageState => {
  const prompt = activePromptBox();
  if (prompt && typeof prompt.closest === "function" && prompt.closest(SELECTORS.composerOverlay)) {
    return "overlay";
  }
  return "default";
};

const tryLearnedRecipe = async (
  label: "Generate" | "Retry",
  goal: RecipeGoal,
  pageState: RecipePageState,
  isSeen: () => boolean,
  options: PressOptions,
): Promise<PressOutcome | undefined> => {
  if (isSeen()) {
    return { ok: true };
  }
  const getRecipes = options.getRecipes ?? askRecipes;
  const reportOutcome = options.onRecipeOutcome ?? sendRecipeOutcome;
  const recipes = await getRecipes("flow", pageState, goal);
  if (recipes.length === 0) {
    return undefined;
  }
  options.signal.throwIfAborted();
  if (isSeen()) {
    return { ok: true };
  }
  const [best] = findRecipeMatches(recipes, {
    goal,
    overlaySelector: SELECTORS.composerOverlay,
    pageState,
    promptBox: activePromptBox(),
    site: "flow",
  });
  if (!best) {
    return undefined;
  }
  await options.beforeAttempt?.();
  if (isSeen()) {
    return { ok: true };
  }
  options.onCandidate?.(best.element);
  let clicked = await clickElementWithDebugger(best.element, "center");
  if (!clicked.ok && !clicked.sentInput && !isSeen()) {
    clicked = await clickElementWithDebugger(best.element, "nearest");
  }
  if (!clicked.ok) {
    console.warn(
      `[tabgate] Flow ${label} learned recipe ${best.recipe.id} failed: ${clicked.reason}`,
    );
    await reportOutcome(best.recipe.id, false);
    return undefined;
  }
  const seen = await isTrueSoon(isSeen, CLICK_SEEN_MS, options.signal);
  await reportOutcome(best.recipe.id, seen);
  if (seen) {
    console.info(`[tabgate] Flow ${label} pressed using learned recipe ${best.recipe.id}`);
    return { ok: true, recipeId: best.recipe.id, strategy: "learned-recipe" };
  }
  console.warn(`[tabgate] Flow ${label} learned recipe ${best.recipe.id} was not seen by the page`);
  return undefined;
};

/**
 * Tries pressing strategies in order, stopping as soon as the page sees a trusted start so a
 * picture is never started twice. Logs each failure and the strategy that worked.
 */
export const pressWithStrategies = async (
  label: "Generate" | "Retry",
  strategies: readonly PressStrategy[],
  getCandidates: () => HTMLButtonElement[],
  options: PressOptions,
  learned?: { goal: RecipeGoal; pageState: RecipePageState },
): Promise<PressOutcome> => {
  const { beforeAttempt, countStarts, onCandidate, onStart, signal } = options;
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
  if (learned && !isSeen()) {
    const recipeOutcome = await tryLearnedRecipe(
      label,
      learned.goal,
      learned.pageState,
      isSeen,
      options,
    );
    if (recipeOutcome) {
      return recipeOutcome;
    }
  }
  return { ok: isSeen() };
};

export const pressGenerate = (options: PressOptions): Promise<PressOutcome> =>
  pressWithStrategies("Generate", GENERATE_STRATEGIES, findGenerateCandidates, options, {
    goal: "flow_generate",
    pageState: flowGeneratePageState(),
  });

export const pressRetry = (options: PressOptions): Promise<PressOutcome> =>
  pressWithStrategies("Retry", RETRY_STRATEGIES, findRetryCandidates, options, {
    goal: "flow_retry",
    pageState: "failed_tile",
  });
