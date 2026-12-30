import { z } from "zod";
import { readJsonFile, writeJsonFile } from "@packages/bridge/json-file";

const stateSchema = z.object({
  available: z.string().nullable().default(null),
  checkAutomatically: z.boolean().default(true),
  checkedAt: z.number().nullable().default(null),
  extensionVersion: z.string().nullable().default(null),
  isExtensionChanged: z.boolean().default(false),
});
export type UpdateState = z.infer<typeof stateSchema>;

export interface UpdateFile {
  read: () => UpdateState;
  write: (changes: Partial<UpdateState>) => void;
}

/** A file that cannot be read turns the automatic check off, because the person may have done so. */
export const createUpdateFile = (file: string): UpdateFile => {
  const read = (): UpdateState => {
    try {
      return readJsonFile(file, stateSchema) ?? stateSchema.parse({});
    } catch {
      return stateSchema.parse({ checkAutomatically: false });
    }
  };
  return {
    read,
    write: (changes) => {
      writeJsonFile(file, { ...read(), ...changes });
    },
  };
};
