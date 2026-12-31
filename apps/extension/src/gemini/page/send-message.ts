import { geminiChatPathSchema } from "@packages/protocol/chat";
import type {
  LearnedRecipe,
  RecipeGoal,
  RecipeIdentity,
  RecipePageState,
  RecipeSite,
} from "@packages/protocol/recipes";
import { clickElementWithDebugger } from "../../page/debugger-client";
import { findAll, findOne, isTrueSoon, pause, wait, waitFor } from "../../page/dom";
import { PageProblem } from "../../page/page-problem";
import { toSitePath } from "../../page/site-path";
import { hasSameLines, pasteText } from "../../page/write-text";
import { createClickLearner } from "../../recipes/learn-click";
import { findRecipeMatches } from "../../recipes/match-recipe";
import { askRecipes, sendRecipeOutcome, sendRecipeRecord } from "../../recipes/recipe-messages";
import { missing, need } from "./gemini-site";
import { checkSignedIn } from "./open-chat";
import { SELECTORS } from "./selectors";

const READY_TIMEOUT_MS = 5000;
const SENT_TIMEOUT_MS = 20_000;
const USER_PRESS_TIMEOUT_MS = 2 * 60 * 1000;
const USER_POLL_MS = 300;
const ASK_USER_SEND_TEXT =
  "tabgate could not find Gemini's Send button. Please press Send yourself.";

const promptBox = (): HTMLElement => need(SELECTORS.promptBox, "the prompt box");

const sendButton = (): HTMLButtonElement | undefined => {
  const button = findOne(SELECTORS.send);
  return button instanceof HTMLButtonElement && !button.disabled ? button : undefined;
};

const geminiPageState = (): RecipePageState =>
  geminiChatPathSchema.safeParse(toSitePath(location.pathname)).success ? "chat" : "default";

/** The message and its answer. The marker keeps older messages, which can load late, apart. */
export const findExchange = (marker: string): HTMLElement | null | undefined =>
  findAll(SELECTORS.query).find((query) => query.textContent.includes(marker))?.parentElement;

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

const waitForUserSend = async (
  marker: string,
  pageState: RecipePageState,
  { commit, onLearned = sendRecipeRecord, onNotice, signal }: SendMessageOptions,
): Promise<boolean> => {
  const controller = new AbortController();
  const learner = createClickLearner({
    context: () => ({
      goal: "gemini_send",
      pageState,
      promptBox: findOne(SELECTORS.promptBox) ?? undefined,
      site: "gemini",
    }),
    onLearned: (recipe) => {
      void onLearned(recipe);
    },
    signal: AbortSignal.any([signal, controller.signal]),
  });
  onNotice?.(ASK_USER_SEND_TEXT);
  const deadline = Date.now() + USER_PRESS_TIMEOUT_MS;
  try {
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      if (findExchange(marker)) {
        commit();
        learner.confirmEffect();
        return true;
      }
      await wait(USER_POLL_MS);
    }
    return false;
  } finally {
    controller.abort();
  }
};

/** Sends the message once. It is never sent again, because it may have arrived after all. */
export const sendMessage = async (
  prompt: string,
  marker: string,
  options: SendMessageOptions,
): Promise<void> => {
  const { commit, getRecipes = askRecipes, onRecipeOutcome = sendRecipeOutcome, signal } = options;
  const message = `${marker}\n\n${prompt}`;
  // Gemini's editor joins the lines of typed text and drops lines of one character.
  if (!(await pasteText(promptBox, message, signal))) {
    throw missing("a prompt box that takes the whole message");
  }
  await pause(signal);
  const isReady = (): boolean =>
    sendButton() !== undefined && hasSameLines(promptBox().innerText, message);
  if (await isTrueSoon(isReady, READY_TIMEOUT_MS, signal)) {
    // The Sign in button can appear after the prompt box.
    checkSignedIn();
    commit();
    sendButton()?.click();
    if (!(await waitFor(() => findExchange(marker), SENT_TIMEOUT_MS, signal))) {
      throw new PageProblem(
        "tabgate pressed Send, but the message did not appear. Look in Gemini before you try again.",
      );
    }
    return;
  }
  if (!hasSameLines(promptBox().innerText, message)) {
    throw missing("the Send button");
  }
  checkSignedIn();
  const pageState = geminiPageState();
  const recipes = await getRecipes("gemini", pageState, "gemini_send");
  const [best] = findRecipeMatches(recipes, {
    goal: "gemini_send",
    pageState,
    promptBox: findOne(SELECTORS.promptBox) ?? undefined,
    site: "gemini",
  });
  if (best) {
    commit();
    const clicked = await clickElementWithDebugger(best.element, "center");
    if (clicked.ok || clicked.sentInput) {
      const appeared =
        (await waitFor(() => findExchange(marker), SENT_TIMEOUT_MS, signal)) !== undefined;
      await onRecipeOutcome(best.recipe.id, appeared);
      if (!appeared) {
        throw new PageProblem(
          "tabgate pressed Send, but the message did not appear. Look in Gemini before you try again.",
        );
      }
      return;
    }
    await onRecipeOutcome(best.recipe.id, false);
  }
  if (await waitForUserSend(marker, pageState, options)) {
    return;
  }
  throw missing("the Send button");
};
