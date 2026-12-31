import { createHash } from "node:crypto";
import { z } from "zod";
import {
  learnedRecipeSchema,
  MAX_CONSECUTIVE_FAILURES,
  MAX_RECIPES_PER_BUCKET,
  MAX_TOTAL_RECIPES,
  type LearnedRecipe,
  type RecipeElement,
  type RecipeGoal,
  type RecipeIdentity,
  type RecipePageState,
  type RecipeSite,
} from "@packages/protocol/recipes";
import { readJsonFile, writeJsonFile } from "../json-file";

const recipeFileSchema = z.object({
  recipes: z.array(learnedRecipeSchema).max(MAX_TOTAL_RECIPES),
  version: z.literal(1),
});

export interface RecipeStore {
  read: () => LearnedRecipe[];
  write: (recipes: readonly LearnedRecipe[]) => void;
}

export interface RecipeBook {
  clear: () => number;
  count: () => number;
  list: () => LearnedRecipe[];
  record: (identity: RecipeIdentity) => LearnedRecipe;
  recordOutcome: (id: string, ok: boolean) => "dropped" | "missing" | "updated";
}

export const computeRecipeScore = (
  successes: number,
  failures: number,
  consecutiveFailures: number,
): number => {
  const reliability = Math.min(successes * 10, 100);
  const penalty = failures * 5 + consecutiveFailures * 20;
  return reliability - penalty;
};

const sortedAttrs = (attrs: Record<string, string> | undefined): string =>
  attrs
    ? Object.entries(attrs)
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key}=${value}`)
        .join("&")
    : "";

const normalizeText = (value: string | undefined): string =>
  (value ?? "").trim().replaceAll(/\s+/g, " ").toLowerCase();

/** Deterministic signature so repeated clicks on the same control update one recipe. */
export const recipeSignature = (
  site: RecipeSite,
  pageState: RecipePageState,
  goal: RecipeGoal,
  element: RecipeElement,
): string => {
  const parts = [
    site,
    pageState,
    goal,
    element.tag.toLowerCase(),
    normalizeText(element.role),
    normalizeText(element.ariaLabel),
    normalizeText(element.title),
    normalizeText(element.text),
    normalizeText(element.type),
    String(element.inOverlay ?? false),
    sortedAttrs(element.dataAttrs),
  ];
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 24);
};

const byRank = (left: LearnedRecipe, right: LearnedRecipe): number =>
  right.score - left.score || right.updatedAt - left.updatedAt;

const cloneRecipe = (recipe: LearnedRecipe): LearnedRecipe => ({
  ...recipe,
  element: {
    ...recipe.element,
    ...(recipe.element.dataAttrs && { dataAttrs: { ...recipe.element.dataAttrs } }),
    ...(recipe.element.landmarks && { landmarks: [...recipe.element.landmarks] }),
    ...(recipe.element.relativeToPrompt && {
      relativeToPrompt: { ...recipe.element.relativeToPrompt },
    }),
  },
});

const sameBucket = (left: LearnedRecipe, right: RecipeIdentity): boolean =>
  left.site === right.site && left.pageState === right.pageState && left.goal === right.goal;

const trimRecipes = (recipes: LearnedRecipe[], target: RecipeIdentity): LearnedRecipe[] => {
  const ranked = [...recipes].sort(byRank);
  const kept: LearnedRecipe[] = [];
  let bucketCount = 0;
  for (const recipe of ranked) {
    if (kept.length >= MAX_TOTAL_RECIPES) {
      break;
    }
    if (sameBucket(recipe, target)) {
      if (bucketCount >= MAX_RECIPES_PER_BUCKET) {
        continue;
      }
      bucketCount += 1;
    }
    kept.push(recipe);
  }
  return kept;
};

/** Stores learned click recipes in a JSON file. A missing or unreadable file starts empty. */
export const createRecipeFile = (file: string): RecipeStore => ({
  read: () => {
    try {
      return readJsonFile(file, recipeFileSchema)?.recipes ?? [];
    } catch {
      return [];
    }
  },
  write: (recipes) => {
    writeJsonFile(file, { recipes, version: 1 });
  },
});

export const createMemoryRecipeStore = (): RecipeStore => {
  let saved: LearnedRecipe[] = [];
  return {
    read: () => saved.map(cloneRecipe),
    write: (recipes) => {
      saved = recipes.map(cloneRecipe);
    },
  };
};

/** Tracks learned element descriptions with success/failure counts and auto-drops stale ones. */
export const createRecipeBook = (
  store: RecipeStore = createMemoryRecipeStore(),
  onChange: () => void = () => undefined,
  now: () => number = Date.now,
): RecipeBook => {
  let recipes: LearnedRecipe[] = store
    .read()
    .filter((recipe) => recipe.consecutiveFailures < MAX_CONSECUTIVE_FAILURES)
    .sort(byRank);

  const save = (): void => {
    recipes.sort(byRank);
    store.write(recipes);
    onChange();
  };

  return {
    clear: () => {
      const removed = recipes.length;
      if (removed === 0) {
        return 0;
      }
      recipes = [];
      save();
      return removed;
    },
    count: () => recipes.length,
    list: () => recipes.map(cloneRecipe),
    record: (identity) => {
      const id = recipeSignature(
        identity.site,
        identity.pageState,
        identity.goal,
        identity.element,
      );
      const timestamp = Math.trunc(now());
      const existing = recipes.find((recipe) => recipe.id === id);
      if (existing) {
        const successes = existing.successes + 1;
        const updated: LearnedRecipe = {
          ...existing,
          consecutiveFailures: 0,
          element: identity.element,
          score: computeRecipeScore(successes, existing.failures, 0),
          successes,
          updatedAt: timestamp,
        };
        recipes = recipes.map((recipe) => (recipe.id === id ? updated : recipe));
        save();
        return cloneRecipe(updated);
      }
      const created: LearnedRecipe = {
        ...identity,
        consecutiveFailures: 0,
        createdAt: timestamp,
        failures: 0,
        id,
        score: computeRecipeScore(1, 0, 0),
        successes: 1,
        updatedAt: timestamp,
      };
      recipes = trimRecipes([created, ...recipes], identity);
      save();
      return cloneRecipe(created);
    },
    recordOutcome: (id, ok) => {
      const existing = recipes.find((recipe) => recipe.id === id);
      if (!existing) {
        return "missing";
      }
      const timestamp = Math.trunc(now());
      if (ok) {
        const successes = existing.successes + 1;
        const updated: LearnedRecipe = {
          ...existing,
          consecutiveFailures: 0,
          score: computeRecipeScore(successes, existing.failures, 0),
          successes,
          updatedAt: timestamp,
        };
        recipes = recipes.map((recipe) => (recipe.id === id ? updated : recipe));
        save();
        return "updated";
      }
      const failures = existing.failures + 1;
      const consecutiveFailures = existing.consecutiveFailures + 1;
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        recipes = recipes.filter((recipe) => recipe.id !== id);
        save();
        return "dropped";
      }
      const updated: LearnedRecipe = {
        ...existing,
        consecutiveFailures,
        failures,
        score: computeRecipeScore(existing.successes, failures, consecutiveFailures),
        updatedAt: timestamp,
      };
      recipes = recipes.map((recipe) => (recipe.id === id ? updated : recipe));
      save();
      return "updated";
    },
  };
};
