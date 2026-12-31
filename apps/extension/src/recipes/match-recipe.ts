import type {
  LearnedRecipe,
  RecipeElement,
  RecipeGoal,
  RecipePageState,
  RecipeSite,
} from "@packages/protocol/recipes";
import { findAll, isVisible } from "../page/dom";
import { buildRecipeElement, INTERACTIVE_SELECTOR, isInsideBanner } from "./build-recipe";

/** Minimum similarity score from element traits alone, independent of past recipe history. */
export const MIN_ELEMENT_MATCH_SCORE = 60;

export interface MatchContext {
  goal: RecipeGoal;
  overlaySelector?: string | undefined;
  pageState: RecipePageState;
  promptBox?: HTMLElement | undefined;
  site: RecipeSite;
}

export interface RecipeMatch {
  element: HTMLElement;
  elementScore: number;
  recipe: LearnedRecipe;
  score: number;
}

const normalize = (value: string | undefined): string =>
  (value ?? "").trim().replaceAll(/\s+/g, " ").toLowerCase();

const tokens = (value: string): Set<string> =>
  new Set(
    value
      .split(/[\s\-_/:.,]+/)
      .map((part) => part.trim())
      .filter((part) => part.length >= 2),
  );

const tokenOverlap = (saved: string, candidate: string): number => {
  const left = tokens(saved);
  const right = tokens(candidate);
  if (left.size === 0 || right.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const word of left) {
    if (right.has(word)) {
      shared += 1;
    }
  }
  return shared / Math.max(left.size, right.size);
};

const isEnabledCandidate = (element: HTMLElement): boolean => {
  if (isInsideBanner(element)) {
    return false;
  }
  if ("disabled" in element && element.disabled === true) {
    return false;
  }
  if (element.ariaDisabled === "true") {
    return false;
  }
  const rect = element.getBoundingClientRect();
  return isVisible(element) && rect.width > 0 && rect.height > 0;
};

const scoreDataAttrs = (
  saved: Record<string, string> | undefined,
  candidate: Record<string, string> | undefined,
): number => {
  if (!saved || !candidate) {
    return 0;
  }
  let score = 0;
  for (const [key, value] of Object.entries(saved)) {
    if (normalize(candidate[key]) === normalize(value)) {
      score += 40;
    }
  }
  return Math.min(score, 120);
};

const scoreTextField = (
  saved: string | undefined,
  candidate: string | undefined,
  exactScore: number,
  partialScore: number,
): number => {
  const left = normalize(saved);
  const right = normalize(candidate);
  if (left === "" || right === "") {
    return 0;
  }
  if (left === right) {
    return exactScore;
  }
  const overlap = tokenOverlap(left, right);
  if (overlap >= 0.5 || right.includes(left) || left.includes(right)) {
    return Math.round(partialScore * Math.max(overlap, 0.5));
  }
  return 0;
};

const scoreRelative = (
  saved: RecipeElement["relativeToPrompt"],
  candidate: RecipeElement["relativeToPrompt"],
): number => {
  if (!saved || !candidate) {
    return 0;
  }
  let score = 0;
  if (saved.containerSame === candidate.containerSame && saved.containerSame) {
    score += 25;
  }
  if (saved.side === candidate.side) {
    score += 15;
  }
  const distance = Math.hypot(saved.dx - candidate.dx, saved.dy - candidate.dy);
  if (distance <= 40) {
    score += 20;
  } else if (distance <= 120) {
    score += 10;
  } else if (distance <= 240) {
    score += 5;
  }
  return score;
};

/** Computes how closely a live element description matches a saved recipe element. */
export const scoreElementMatch = (saved: RecipeElement, candidate: RecipeElement): number => {
  let score = 0;
  if (normalize(saved.tag) === normalize(candidate.tag)) {
    score += 20;
  }
  if (saved.role && normalize(saved.role) === normalize(candidate.role)) {
    score += 25;
  }
  score += scoreTextField(saved.ariaLabel, candidate.ariaLabel, 60, 30);
  score += scoreTextField(saved.title, candidate.title, 30, 15);
  score += scoreTextField(saved.text, candidate.text, 35, 20);
  if (saved.type && normalize(saved.type) === normalize(candidate.type)) {
    score += 15;
  }
  score += scoreDataAttrs(saved.dataAttrs, candidate.dataAttrs);
  if (saved.inOverlay !== undefined && saved.inOverlay === candidate.inOverlay) {
    score += 20;
  }
  if (saved.landmarks && candidate.landmarks) {
    const shared = saved.landmarks.filter((item) => candidate.landmarks?.includes(item)).length;
    score += Math.min(shared * 10, 30);
  }
  score += scoreRelative(saved.relativeToPrompt, candidate.relativeToPrompt);
  return score;
};

const recipeReliabilityBonus = (recipe: LearnedRecipe): number =>
  Math.min(recipe.successes * 5, 25) - recipe.consecutiveFailures * 15;

/** Finds live DOM elements matching learned recipes for the exact site, page state, and goal. */
export const findRecipeMatches = (
  recipes: readonly LearnedRecipe[],
  context: MatchContext,
  root: ParentNode = document,
): RecipeMatch[] => {
  const relevant = recipes.filter(
    (recipe) =>
      recipe.site === context.site &&
      recipe.pageState === context.pageState &&
      recipe.goal === context.goal,
  );
  if (relevant.length === 0) {
    return [];
  }
  const candidates = findAll(INTERACTIVE_SELECTOR, root)
    .filter(isEnabledCandidate)
    .map((element) => ({
      desc: buildRecipeElement(element, context),
      element,
    }));
  if (candidates.length === 0) {
    return [];
  }

  const bestByElement = new Map<HTMLElement, RecipeMatch>();
  for (const recipe of relevant) {
    for (const candidate of candidates) {
      const elementScore = scoreElementMatch(recipe.element, candidate.desc);
      if (elementScore < MIN_ELEMENT_MATCH_SCORE) {
        continue;
      }
      const score = elementScore + recipeReliabilityBonus(recipe);
      const current = bestByElement.get(candidate.element);
      if (!current || score > current.score) {
        bestByElement.set(candidate.element, {
          element: candidate.element,
          elementScore,
          recipe,
          score,
        });
      }
    }
  }
  return [...bestByElement.values()].sort(
    (left, right) => right.score - left.score || right.elementScore - left.elementScore,
  );
};
