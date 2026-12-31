import { z } from "zod";
import {
  learnedRecipeSchema,
  RECIPE_GOALS,
  RECIPE_PAGE_STATES,
  RECIPE_SITES,
  recipeIdentitySchema,
  type LearnedRecipe,
  type RecipeGoal,
  type RecipeIdentity,
  type RecipePageState,
  type RecipeSite,
} from "@packages/protocol/recipes";

/** Messages sent from an injected page script to the background worker for learned clicks. */
export const recipePageRequestSchema = z.discriminatedUnion("type", [
  z.object({
    goal: z.enum(RECIPE_GOALS),
    pageState: z.enum(RECIPE_PAGE_STATES),
    site: z.enum(RECIPE_SITES),
    type: z.literal("getRecipes"),
  }),
  z.object({
    recipe: recipeIdentitySchema,
    type: z.literal("recordRecipe"),
  }),
  z.object({
    id: z.string().min(1).max(128),
    ok: z.boolean(),
    type: z.literal("recipeOutcome"),
  }),
]);
export type RecipePageRequest = z.infer<typeof recipePageRequestSchema>;

export const recipesAnswerSchema = z.object({
  recipes: z.array(learnedRecipeSchema),
});

export const recipeAckSchema = z.object({ ok: z.boolean() });

export const askRecipes = async (
  site: RecipeSite,
  pageState: RecipePageState,
  goal: RecipeGoal,
): Promise<LearnedRecipe[]> => {
  try {
    const answer: unknown = await chrome.runtime.sendMessage({
      goal,
      pageState,
      site,
      type: "getRecipes",
    } satisfies RecipePageRequest);
    const parsed = recipesAnswerSchema.safeParse(answer);
    return parsed.success ? parsed.data.recipes : [];
  } catch {
    return [];
  }
};

export const sendRecipeRecord = async (recipe: RecipeIdentity): Promise<boolean> => {
  try {
    const answer: unknown = await chrome.runtime.sendMessage({
      recipe,
      type: "recordRecipe",
    } satisfies RecipePageRequest);
    const parsed = recipeAckSchema.safeParse(answer);
    return parsed.success && parsed.data.ok;
  } catch {
    return false;
  }
};

export const sendRecipeOutcome = async (id: string, ok: boolean): Promise<boolean> => {
  try {
    const answer: unknown = await chrome.runtime.sendMessage({
      id,
      ok,
      type: "recipeOutcome",
    } satisfies RecipePageRequest);
    const parsed = recipeAckSchema.safeParse(answer);
    return parsed.success && parsed.data.ok;
  } catch {
    return false;
  }
};
