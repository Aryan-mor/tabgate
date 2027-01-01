import { z } from "zod";
import type { PictureFile } from "@packages/protocol/files";
import { VIDEO_SETTINGS, videoRequestSchema } from "@packages/protocol/videos";
import { ApiError } from "../api-error";
import { parseBody, parseValue } from "../http";
import { formTexts, fromDataUrl, fromFormFile, readForm, toUploadedPicture } from "../uploads";

export const VIDEO_MODEL = "flow-video";

/** One video that is asked for. */
export interface VideoTask {
  /** The start frame, then the end frame when there is one. */
  frames: readonly PictureFile[];
  prompt: string;
}

const fieldsSchema = z.object({
  // In a form every value is a text.
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the field name of the API
  allow_credits: z.union([z.boolean(), z.stringbool()]).nullish(),
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the field name of the API
  aspect_ratio: z.string().nullish(),
  model: z.string().nullish(),
  n: z.coerce.number().nullish(),
  prompt: videoRequestSchema.shape.prompt,
  seconds: z.coerce.number().nullish(),
});

const jsonSchema = fieldsSchema.extend({
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the field name of the API
  end_image_url: z.string().nullish(),
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the field name of the API
  image_url: z.string().nullish(),
});

const refuse = (problem: string): never => {
  throw new ApiError("unsupported_parameter", problem);
};

/** Refuses what would give a wrong video, and what did not allow to pay for one. */
const toTask = (
  {
    allow_credits: allowsCredits,
    aspect_ratio: shape,
    model,
    n,
    prompt,
    seconds,
  }: z.output<typeof fieldsSchema>,
  frames: readonly Uint8Array<ArrayBuffer>[],
): VideoTask => {
  if ((model ?? VIDEO_MODEL) !== VIDEO_MODEL) {
    throw new ApiError("model_not_found", `The only video model is ${VIDEO_MODEL}.`);
  }
  if (allowsCredits !== true) {
    throw new ApiError(
      "credits_not_allowed",
      "A video costs credits of Flow. Send allow_credits=true to allow that. Nothing was sent.",
    );
  }
  if ((n ?? 1) !== 1) {
    return refuse("One video is made per request.");
  }
  if ((shape ?? VIDEO_SETTINGS.shape) !== VIDEO_SETTINGS.shape) {
    return refuse(`Videos are made in ${VIDEO_SETTINGS.shape} only.`);
  }
  if ((seconds ?? VIDEO_SETTINGS.seconds) !== VIDEO_SETTINGS.seconds) {
    return refuse(`Videos are ${VIDEO_SETTINGS.seconds} seconds long.`);
  }
  if (frames.length === 0) {
    throw new ApiError("invalid_request", "Give a start frame.");
  }
  return { frames: frames.map(toUploadedPicture), prompt };
};

const readFormRequest = async (body: Buffer, contentType: string): Promise<VideoTask> => {
  const form = await readForm(body, contentType);
  const [start, end] = [form.get("image"), form.get("end_image")];
  if (start === null && end !== null) {
    throw new ApiError("invalid_request", "An end frame needs a start frame.");
  }
  const files = [start, end].filter((file) => file !== null);
  const frames = await Promise.all(files.map(fromFormFile));
  return toTask(parseValue(formTexts(form), fieldsSchema), frames);
};

/** `POST /v1/videos/generations`, as a form with files or as JSON with data: addresses. */
export const readVideoRequest = async (body: Buffer, contentType: string): Promise<VideoTask> => {
  if (contentType.startsWith("multipart/form-data")) {
    return readFormRequest(body, contentType);
  }
  const {
    end_image_url: endUrl,
    image_url: startUrl,
    ...fields
  } = parseBody(body.toString("utf8"), jsonSchema);
  if (!startUrl && endUrl) {
    throw new ApiError("invalid_request", "An end frame needs a start frame.");
  }
  const urls = [startUrl, endUrl].filter((url) => typeof url === "string");
  return toTask(fields, urls.map(fromDataUrl));
};
