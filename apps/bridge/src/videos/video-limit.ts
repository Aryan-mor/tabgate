import { z } from "zod";
import { DEFAULT_MAX_VIDEOS } from "@packages/bridge/api/video-budget";
import { readJsonFile, writeJsonFile } from "@packages/bridge/json-file";
import { maxVideosSchema } from "@packages/control-api/requests";

const fileSchema = z.object({ maxPerRun: maxVideosSchema });

/** How many videos one run may pay for, which only the person changes. */
export interface VideoLimit {
  /** Zero when the file cannot be read, so that a broken file never lets money be spent. */
  read: () => number;
  write: (maxPerRun: number) => void;
}

export const createVideoLimit = (file: string): VideoLimit => ({
  read: () => {
    try {
      return readJsonFile(file, fileSchema)?.maxPerRun ?? DEFAULT_MAX_VIDEOS;
    } catch {
      return 0;
    }
  },
  write: (maxPerRun) => {
    writeJsonFile(file, { maxPerRun });
  },
});
