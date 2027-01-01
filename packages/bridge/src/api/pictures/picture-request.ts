import { z } from "zod";
import { MAX_REFERENCES } from "@packages/protocol/limits";
import { pictureRequestSchema, type PictureRequest } from "@packages/protocol/pictures";
import { ApiError } from "../api-error";
import { parseBody, parseValue } from "../http";
import { formTexts, fromDataUrl, fromFormFile, readForm, toUploadedPicture } from "../uploads";
import { MAX_REFERENCE_DESCRIPTION_LENGTH, REFERENCE_KINDS, type PictureReference } from "./minors";
import { pictureSettings } from "./picture-settings";

export const IMAGE_MODEL = "flow-image";

/** One picture that is asked for. */
export interface PictureTask {
  references: readonly PictureReference[];
  request: PictureRequest;
}

const referenceMetaSchema = z.object({
  description: z.string().trim().max(MAX_REFERENCE_DESCRIPTION_LENGTH).nullish(),
  kind: z.enum(REFERENCE_KINDS).nullish(),
  minor: z.boolean().nullish(),
});
type ReferenceMeta = z.output<typeof referenceMetaSchema>;

const fieldsSchema = z.object({
  mask: z.unknown().optional(),
  model: z.string().nullish(),
  // In a form every value is a text.
  n: z.coerce.number().nullish(),
  prompt: pictureRequestSchema.shape.prompt,
  quality: z.string().nullish(),
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the field name of OpenAI
  response_format: z.string().nullish(),
  size: z.string().nullish(),
  stream: z.union([z.boolean(), z.stringbool()]).nullish(),
});
type Fields = z.output<typeof fieldsSchema>;

const editSchema = fieldsSchema.extend({
  images: z
    .array(
      referenceMetaSchema.extend({
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the field names of OpenAI
        file_id: z.string().nullish(),
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the field name of OpenAI
        image_url: z.string().nullish(),
      }),
    )
    .nullish(),
});

const refuse = (problem: string): never => {
  throw new ApiError("unsupported_parameter", problem);
};

/** Refuses what would give a wrong result if it was ignored. */
const toRequest = ({ mask, model, n, prompt, quality, ...fields }: Fields): PictureRequest => {
  if ((model ?? IMAGE_MODEL) !== IMAGE_MODEL) {
    throw new ApiError("model_not_found", `The only picture model is ${IMAGE_MODEL}.`);
  }
  if ((n ?? 1) > 1) {
    return refuse("Only one picture can be asked for.");
  }
  if (mask !== undefined && mask !== null) {
    return refuse("Flow cannot change only a part of a picture, so a mask cannot be used.");
  }
  if (fields.stream) {
    return refuse("A picture cannot be streamed.");
  }
  if (fields.response_format === "url") {
    return refuse("There is no address for a picture. It comes as b64_json.");
  }
  return { prompt, ...pictureSettings(fields.size, quality) };
};

const toEditTask = (fields: Fields, references: readonly PictureReference[]): PictureTask => {
  const request = toRequest(fields);
  if (references.length === 0) {
    throw new ApiError("invalid_request", `Give one to ${MAX_REFERENCES} pictures.`);
  }
  const uploaded = references.filter(({ file }) => file !== undefined).length;
  if (uploaded > MAX_REFERENCES) {
    throw new ApiError("invalid_request", `Give one to ${MAX_REFERENCES} pictures.`);
  }
  return { references, request };
};

const toReferenceMeta = (raw: string | undefined): readonly ReferenceMeta[] | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  return parseBody(raw, z.array(referenceMetaSchema));
};

const pairFormReferences = (
  pictures: readonly Uint8Array<ArrayBuffer>[],
  metadata: readonly ReferenceMeta[] | undefined,
): PictureReference[] => {
  if (!metadata) {
    return pictures.map((bytes) => ({ file: toUploadedPicture(bytes), minor: false }));
  }
  if (metadata.length === pictures.length) {
    return metadata.map((meta, index) => {
      const minor = meta.minor ?? false;
      const bytes = pictures[index];
      return {
        description: meta.description ?? undefined,
        file: !minor && bytes ? toUploadedPicture(bytes) : undefined,
        kind: meta.kind ?? undefined,
        minor,
      };
    });
  }
  const nonMinorCount = metadata.filter(({ minor }) => !(minor ?? false)).length;
  if (metadata.length === 0 || pictures.length !== nonMinorCount) {
    throw new ApiError(
      "invalid_request",
      "The references list must match the uploaded pictures, or omit files for minor entries.",
    );
  }
  let fileIndex = 0;
  return metadata.map((meta) => {
    const minor = meta.minor ?? false;
    if (minor) {
      return {
        description: meta.description ?? undefined,
        file: undefined,
        kind: meta.kind ?? undefined,
        minor,
      };
    }
    const bytes = pictures[fileIndex];
    fileIndex += 1;
    return {
      description: meta.description ?? undefined,
      file: bytes ? toUploadedPicture(bytes) : undefined,
      kind: meta.kind ?? undefined,
      minor,
    };
  });
};

/** `POST /v1/images/generations` */
export const readGeneration = (body: string): PictureTask => ({
  references: [],
  request: toRequest(parseBody(body, fieldsSchema)),
});

const readFormEdit = async (body: Buffer, contentType: string): Promise<PictureTask> => {
  const form = await readForm(body, contentType);
  const files = [...form.getAll("image"), ...form.getAll("image[]")];
  const pictures = await Promise.all(files.map(fromFormFile));
  const texts = formTexts(form);
  const metadata = toReferenceMeta(
    typeof texts.references === "string" ? texts.references : undefined,
  );
  const mask = form.has("mask") ? true : undefined;
  return toEditTask(
    parseValue({ ...texts, mask }, fieldsSchema),
    pairFormReferences(pictures, metadata),
  );
};

/** `POST /v1/images/edits`, as a form with files or as JSON with data: addresses. */
export const readEdit = async (body: Buffer, contentType: string): Promise<PictureTask> => {
  if (contentType.startsWith("multipart/form-data")) {
    return readFormEdit(body, contentType);
  }
  const { images, ...fields } = parseBody(body.toString("utf8"), editSchema);
  const references = (images ?? []).map((image): PictureReference => {
    const minor = image.minor ?? false;
    const hasImageUrl = image.image_url !== undefined && image.image_url !== null;
    if (minor) {
      if (hasImageUrl) {
        fromDataUrl(image.image_url);
      }
      return {
        description: image.description ?? undefined,
        file: undefined,
        kind: image.kind ?? undefined,
        minor,
      };
    }
    return {
      description: image.description ?? undefined,
      file: toUploadedPicture(fromDataUrl(image.image_url)),
      kind: image.kind ?? undefined,
      minor,
    };
  });
  return toEditTask(fields, references);
};
