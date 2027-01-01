import { z } from "zod";
import { accountIssueSchema, accountsSchema } from "./accounts";
import { flowProjectChoiceSchema, flowProjectPathSchema } from "./flow-project";
import { MAX_PROBLEM_LENGTH, MAX_PROMPT_LENGTH, MAX_VIDEO_BYTES, MAX_VIDEO_FRAMES } from "./limits";
import { fileInfoSchema } from "./pictures";

/** What Flow is set to for every video. One video at a time. */
export const VIDEO_SETTINGS = {
  model: "Veo 3.1 - Lite",
  seconds: 8,
  shape: "9:16",
} as const;

export const VIDEO_MEDIA_TYPES = ["video/mp4"] as const;
export type VideoMediaType = (typeof VIDEO_MEDIA_TYPES)[number];

/** `waitingForPress` means the extension could not press the button and asks the person to. */
export const VIDEO_STEPS = ["opening", "preparing", "waitingForPress", "making", "saving"] as const;
export type VideoStep = (typeof VIDEO_STEPS)[number];

/** Why Flow made no video. `page` is everything Flow itself did not say. */
export const VIDEO_FAILURES = ["policy", "quota", "failed", "timeout", "page"] as const;
export type VideoFailure = (typeof VIDEO_FAILURES)[number];

export const videoRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(MAX_PROMPT_LENGTH),
});
export type VideoRequest = z.infer<typeof videoRequestSchema>;

/** Announces the finished video. Its bytes follow in `filePart` messages. */
export const videoFileInfoSchema = z.object({
  bytes: z.number().int().positive().max(MAX_VIDEO_BYTES),
  mediaType: z.enum(VIDEO_MEDIA_TYPES),
});
export type VideoFileInfo = z.infer<typeof videoFileInfoSchema>;

const id = z.uuid();

/** What the app asks for in Flow's video mode. The frames follow in `filePart` messages. */
export const videoOrderSchema = z.discriminatedUnion("type", [
  z.object({
    accounts: accountsSchema.optional(),
    flowProject: flowProjectChoiceSchema.optional(),
    /** The start frame, then the end frame when there is one. */
    frames: z.array(fileInfoSchema).min(1).max(MAX_VIDEO_FRAMES),
    id,
    request: videoRequestSchema,
    type: z.literal("videoStart"),
  }),
  z.object({ id, type: z.literal("videoStop") }),
]);
export type VideoOrder = z.infer<typeof videoOrderSchema>;

/** What the extension reports about the video. */
export const videoReportSchema = z.discriminatedUnion("type", [
  z.object({
    /** What Flow says the video costs. */
    credits: z.number().int().min(0).optional(),
    id,
    /** `making` is sent before the button is pressed, so it counts as pressed. */
    step: z.enum(VIDEO_STEPS),
    type: z.literal("videoStep"),
  }),
  z.object({ file: videoFileInfoSchema, id, type: z.literal("videoFile") }),
  z.object({
    /** As for a picture. */
    accountIssue: accountIssueSchema.optional(),
    code: z.enum(VIDEO_FAILURES),
    id,
    isWarning: z.boolean(),
    problem: z.string().min(1).max(MAX_PROBLEM_LENGTH),
    type: z.literal("videoFailed"),
  }),
  /** Sent only for an order that chose a Flow project. */
  z.object({ id, path: flowProjectPathSchema, type: z.literal("videoProjectOpened") }),
]);
export type VideoReport = z.infer<typeof videoReportSchema>;
