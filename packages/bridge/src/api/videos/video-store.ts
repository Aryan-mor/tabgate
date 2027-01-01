import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { videoFileInfoSchema } from "@packages/protocol/videos";
import { readJsonFile, writeJsonFile } from "../../json-file";
import { ERROR_CODES } from "../api-error";

const recordSchema = z.object({
  /** What the request asked for, so that the same id cannot stand for two videos. */
  content: z.string(),
  credits: z.number().nullable(),
  error: z.object({ code: z.enum(ERROR_CODES), message: z.string() }).nullable(),
  file: videoFileInfoSchema.nullable(),
});
export type VideoRecord = z.infer<typeof recordSchema>;

/** The app and its request id. Both are safe as file names. */
export interface VideoKey {
  appId: string;
  id: string;
}

/**
 * The videos on disk, with a note for each request that may have reached Flow. The note is written
 * before anything is sent, so that no video is paid for twice, also after a restart.
 */
export interface VideoStore {
  /** Undefined when nothing was sent with this id. */
  find: (key: VideoKey) => VideoRecord | undefined;
  /** Where the video is, once the record has a file. */
  pathOf: (key: VideoKey) => string;
  remove: (key: VideoKey) => void;
  save: (key: VideoKey, bytes: Uint8Array) => string;
  write: (key: VideoKey, record: VideoRecord) => void;
}

export const createVideoStore = (folder: string): VideoStore => {
  const fileOf = ({ appId, id }: VideoKey, extension: "json" | "mp4"): string =>
    path.resolve(folder, appId, `${id}.${extension}`);
  const prepare = (file: string): string => {
    mkdirSync(path.dirname(file), { recursive: true });
    return file;
  };

  return {
    find: (key) => readJsonFile(fileOf(key, "json"), recordSchema),
    pathOf: (key) => fileOf(key, "mp4"),
    remove: (key) => {
      rmSync(fileOf(key, "json"), { force: true });
    },
    save: (key, bytes) => {
      const file = prepare(fileOf(key, "mp4"));
      writeFileSync(`${file}.tmp`, bytes);
      renameSync(`${file}.tmp`, file);
      return file;
    },
    write: (key, record) => {
      writeJsonFile(prepare(fileOf(key, "json")), record);
    },
  };
};
