import { z } from "zod";
import { readJsonFile, writeJsonFile } from "../../json-file";
import { toWireJson } from "../wire";
import { appSchema, PERMISSIONS, type AppStore } from "./app-book";

const savedSchema = z
  .object({
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the file
    created_at: z.number(),
    id: z.string(),
    name: z.string(),
    // A permission that no longer exists is dropped, so that the app stays connected.
    permissions: z
      .array(z.string())
      .transform((saved) => PERMISSIONS.filter((known) => saved.includes(known))),
  })
  .transform(({ created_at: createdAt, ...app }) => ({ ...app, createdAt }))
  .pipe(appSchema);

const fileSchema = z.array(savedSchema);

/** Keeps the apps in a JSON file. A file that cannot be read connects no app. */
export const createAppFile = (file: string): AppStore => ({
  read: () => {
    try {
      return readJsonFile(file, fileSchema) ?? [];
    } catch {
      return [];
    }
  },
  write: (apps) => {
    const saved: unknown = JSON.parse(toWireJson(apps));
    writeJsonFile(file, saved);
  },
});
