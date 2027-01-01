import { z } from "zod";

const appSchema = z.object({
  /** In seconds. */
  createdAt: z.number(),
  id: z.string(),
  name: z.string(),
  permissions: z.array(z.string()),
});

const connectRequestSchema = z.object({
  code: z.string(),
  /** In seconds. */
  expiresAt: z.number(),
  id: z.string(),
  name: z.string(),
  permissions: z.array(z.string()),
});

const warningSchema = z.object({
  id: z.string(),
  message: z.string(),
  site: z.enum(["flow", "gemini"]),
});

const usedUpAccountSchema = z.object({
  account: z.string(),
  /** What Flow said. */
  message: z.string(),
  /** In seconds. */
  until: z.number(),
});

const updateSchema = z.object({
  /** The newer version that was found. */
  available: z.string().nullable(),
  /** False for a copy that was not installed: the person downloads it. */
  canInstall: z.boolean(),
  checkAutomatically: z.boolean(),
  /** In seconds. */
  checkedAt: z.number().nullable(),
  /** The update brought another extension, so Chrome has to load it again. */
  isExtensionChanged: z.boolean(),
  problem: z.string().nullable(),
});

/** Everything the control page and `status` show. It holds no key. */
export const viewSchema = z.object({
  accounts: z.array(z.string()),
  accountsProblem: z.string().nullable(),
  /** What runs now, in words. */
  activity: z.object({ running: z.string().nullable(), waiting: z.number() }),
  apiUrl: z.string(),
  apps: z.array(appSchema),
  chrome: z.object({
    extensionFolder: z.string().nullable(),
    state: z.enum(["connected", "offline", "unavailable", "unpaired"]),
  }),
  learnedRecipes: z.number().int().min(0),
  request: connectRequestSchema.nullable(),
  update: updateSchema,
  /** The accounts that Flow is not asked with for a while, after their usage limit. */
  usedUpAccounts: z.array(usedUpAccountSchema),
  version: z.string(),
  /** The videos of Flow that this run paid for, and may pay for. */
  videos: z.object({ maxPerRun: z.number().int().min(0), used: z.number().int().min(0) }),
  warnings: z.array(warningSchema),
});
export type ControlView = z.infer<typeof viewSchema>;
export type ConnectRequestView = z.infer<typeof connectRequestSchema>;
export type UpdateView = z.infer<typeof updateSchema>;
