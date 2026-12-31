import type { RecipeIdentity } from "@packages/protocol/recipes";
import {
  buildRecipeIdentity,
  findInteractiveTarget,
  isInsideBanner,
  type BuildRecipeContext,
} from "./build-recipe";

export const LEARN_EFFECT_WINDOW_MS = 10_000;

export interface ClickLearnerOptions {
  context: () => BuildRecipeContext;
  /** Called only when a trusted click made while waiting is followed by the expected effect. */
  onLearned: (recipe: RecipeIdentity) => void;
  signal: AbortSignal;
  windowMs?: number;
}

export interface ClickLearner {
  /** Confirms that the expected effect happened; records the recent click if inside the window. */
  confirmEffect: () => RecipeIdentity | undefined;
  /** Whether a trusted click is currently pending confirmation inside the window. */
  hasPending: () => boolean;
}

interface PendingClick {
  at: number;
  recipe: RecipeIdentity;
}

/**
 * Listens in capture phase only while `signal` is active. Stores a recipe only when the expected
 * effect follows a trusted user click within `windowMs`.
 */
export const createClickLearner = ({
  context,
  onLearned,
  signal,
  windowMs = LEARN_EFFECT_WINDOW_MS,
}: ClickLearnerOptions): ClickLearner => {
  let pending: PendingClick | undefined;

  const isFresh = (entry: PendingClick | undefined): entry is PendingClick =>
    entry !== undefined && Date.now() - entry.at <= windowMs;

  document.addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted) {
        return;
      }
      const element = findInteractiveTarget(event.target);
      if (!element || isInsideBanner(element)) {
        return;
      }
      pending = {
        at: Date.now(),
        recipe: buildRecipeIdentity(element, context()),
      };
    },
    { capture: true, signal },
  );

  return {
    confirmEffect: () => {
      if (!isFresh(pending)) {
        pending = undefined;
        return undefined;
      }
      const { recipe } = pending;
      pending = undefined;
      onLearned(recipe);
      return recipe;
    },
    hasPending: () => isFresh(pending),
  };
};
