import type { PictureFile } from "@packages/protocol/files";
import { MAX_FILE_BYTES } from "@packages/protocol/limits";
import { ApiError } from "./api-error";
import { readPicture } from "./pictures/picture-bytes";

const refuse = (problem: string): never => {
  throw new ApiError("unsupported_parameter", problem);
};

export const toUploadedPicture = (bytes: Uint8Array<ArrayBuffer>): PictureFile => {
  const facts = readPicture(bytes);
  if (!facts || bytes.length > MAX_FILE_BYTES) {
    const limit = MAX_FILE_BYTES / 1024 / 1024;
    throw new ApiError(
      "invalid_request",
      `Each picture must be PNG, JPEG or WebP up to ${limit} MB.`,
    );
  }
  return { bytes, mediaType: facts.mediaType };
};

/** Nothing is fetched for a caller, so only the picture itself is taken. */
export const fromDataUrl = (url: string | null | undefined): Uint8Array<ArrayBuffer> => {
  const start = url?.startsWith("data:") ? url.indexOf(";base64,") : -1;
  if (start < 0) {
    return refuse("Send each picture as a data: address with base64, not as a file id or a link.");
  }
  return Buffer.from((url ?? "").slice(start + ";base64,".length), "base64");
};

export const readForm = async (body: Buffer, contentType: string): Promise<FormData> => {
  try {
    const form = new Response(new Uint8Array(body), { headers: { "content-type": contentType } });
    return await form.formData();
  } catch {
    throw new ApiError("invalid_request", "The form cannot be read.");
  }
};

export const fromFormFile = async (file: FormDataEntryValue): Promise<Uint8Array<ArrayBuffer>> =>
  typeof file === "string"
    ? refuse("Send each picture as a file.")
    : new Uint8Array(await file.arrayBuffer());

/** The fields of a form that are texts. */
export const formTexts = (form: FormData): Record<string, FormDataEntryValue> =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === "string"));
