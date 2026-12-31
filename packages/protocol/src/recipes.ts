import { z } from "zod";

export const RECIPE_SITES = ["flow", "gemini"] as const;
export type RecipeSite = (typeof RECIPE_SITES)[number];

export const RECIPE_GOALS = ["flow_generate", "flow_retry", "gemini_send"] as const;
export type RecipeGoal = (typeof RECIPE_GOALS)[number];

export const RECIPE_PAGE_STATES = ["chat", "default", "failed_tile", "overlay"] as const;
export type RecipePageState = (typeof RECIPE_PAGE_STATES)[number];

export const RELATIVE_SIDES = ["above", "below", "inside", "left", "overlap", "right"] as const;
export type RelativeSide = (typeof RELATIVE_SIDES)[number];

export const MAX_RECIPE_TEXT_LENGTH = 60;
export const MAX_RECIPE_ATTR_KEY_LENGTH = 40;
export const MAX_RECIPE_ATTR_COUNT = 6;
export const MAX_RECIPE_LANDMARKS = 3;
export const MAX_RECIPES_PER_BUCKET = 8;
export const MAX_TOTAL_RECIPES = 40;
export const MAX_CONSECUTIVE_FAILURES = 3;

export const relativeToPromptSchema = z.object({
  containerSame: z.boolean(),
  dx: z.number().int().min(-10_000).max(10_000),
  dy: z.number().int().min(-10_000).max(10_000),
  side: z.enum(RELATIVE_SIDES),
});
export type RelativeToPrompt = z.infer<typeof relativeToPromptSchema>;

/** Privacy-safe description of an interactive element, with no full page or prompt text. */
export const recipeElementSchema = z.object({
  ariaLabel: z.string().max(MAX_RECIPE_TEXT_LENGTH).optional(),
  dataAttrs: z
    .record(
      z.string().min(1).max(MAX_RECIPE_ATTR_KEY_LENGTH),
      z.string().max(MAX_RECIPE_TEXT_LENGTH),
    )
    .refine((attrs) => Object.keys(attrs).length <= MAX_RECIPE_ATTR_COUNT, {
      error: `At most ${MAX_RECIPE_ATTR_COUNT} data attributes are allowed.`,
    })
    .optional(),
  inOverlay: z.boolean().optional(),
  landmarks: z
    .array(z.string().min(1).max(MAX_RECIPE_ATTR_KEY_LENGTH))
    .max(MAX_RECIPE_LANDMARKS)
    .optional(),
  relativeToPrompt: relativeToPromptSchema.optional(),
  role: z.string().max(32).optional(),
  tag: z.string().min(1).max(32),
  text: z.string().max(MAX_RECIPE_TEXT_LENGTH).optional(),
  title: z.string().max(MAX_RECIPE_TEXT_LENGTH).optional(),
  type: z.string().max(32).optional(),
});
export type RecipeElement = z.infer<typeof recipeElementSchema>;

export const recipeIdentitySchema = z.object({
  element: recipeElementSchema,
  goal: z.enum(RECIPE_GOALS),
  pageState: z.enum(RECIPE_PAGE_STATES),
  site: z.enum(RECIPE_SITES),
});
export type RecipeIdentity = z.infer<typeof recipeIdentitySchema>;

export const learnedRecipeSchema = recipeIdentitySchema.extend({
  consecutiveFailures: z.number().int().min(0),
  createdAt: z.number().int().min(0),
  failures: z.number().int().min(0),
  id: z.string().min(1).max(128),
  score: z.number(),
  successes: z.number().int().min(0),
  updatedAt: z.number().int().min(0),
});
export type LearnedRecipe = z.infer<typeof learnedRecipeSchema>;

export const recipeRecordMessageSchema = z.object({
  recipe: recipeIdentitySchema,
  type: z.literal("recipeRecord"),
});

export const recipeOutcomeMessageSchema = z.object({
  id: z.string().min(1).max(128),
  ok: z.boolean(),
  type: z.literal("recipeOutcome"),
});

export const recipeEventSchema = z.discriminatedUnion("type", [
  recipeRecordMessageSchema,
  recipeOutcomeMessageSchema,
]);
export type RecipeEvent = z.infer<typeof recipeEventSchema>;

export const recipesSyncMessageSchema = z.object({
  recipes: z.array(learnedRecipeSchema).max(MAX_TOTAL_RECIPES),
  type: z.literal("recipesSync"),
});
export type RecipesSyncMessage = z.infer<typeof recipesSyncMessageSchema>;
