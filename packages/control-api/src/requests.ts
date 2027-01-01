import { z } from "zod";

const codeSchema = z.string().min(1).max(20);

/** The bodies that change something, and the answers that carry something. */
export const sessionRequestSchema = z.object({ ticket: z.string().min(1).max(200) });
export const sessionAnswerSchema = z.object({ token: z.string().min(1) });

export const allowRequestSchema = z.object({ code: codeSchema });
export const denyRequestSchema = z.object({ code: codeSchema });

export const accountsRequestSchema = z.object({ accounts: z.array(z.string()) });
export const unlockRequestSchema = z.object({ warningId: z.string().min(1) });

export const autostartSchema = z.object({ state: z.enum(["off", "on", "unsupported"]) });
export type AutostartState = z.infer<typeof autostartSchema>["state"];
export const autostartRequestSchema = z.object({ isOn: z.boolean() });

/** How many videos one run of the program may pay for. */
export const maxVideosSchema = z.number().int().min(0).max(100);
export const videoLimitRequestSchema = z.object({ maxPerRun: maxVideosSchema });

export const updateSettingsSchema = z.object({ checkAutomatically: z.boolean() });

export const pairAnswerSchema = z.object({ code: z.string(), expiresAt: z.number() });
export const clearRecipesAnswerSchema = z.object({ cleared: z.number().int().min(0) });
export const setupAnswerSchema = z.object({ text: z.string() });
export const errorAnswerSchema = z.object({ error: z.object({ message: z.string() }) });
