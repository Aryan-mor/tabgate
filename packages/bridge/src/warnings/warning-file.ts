import { createHash } from "node:crypto";
import { z } from "zod";
import { readJsonFile, writeJsonFile } from "../json-file";
import { SITE_NAMES, SITES, type Site, type SiteWarning, type WarningStore } from "./warning-lock";

/** A text alone is how earlier versions saved a warning. */
const savedSchema = z.union([z.string(), z.object({ id: z.string(), message: z.string() })]);
const fileSchema = z.partialRecord(z.enum(SITES), savedSchema);

/** The same id at every start, for a warning that was saved without one. */
const withId = (site: Site, message: string): SiteWarning => ({
  id: createHash("sha256").update(`${site}\n${message}`).digest("hex").slice(0, 32),
  message,
});

const unreadable = (site: Site): [Site, SiteWarning] => [
  site,
  withId(
    site,
    `It is not known whether ${SITE_NAMES[site]} showed a warning, because the saved file cannot be read. Look in ${SITE_NAMES[site]} before you continue.`,
  ),
];

/** Keeps the warnings in a JSON file. A file that cannot be read locks every site. */
export const createWarningFile = (file: string): WarningStore => ({
  read: () => {
    try {
      const saved = readJsonFile(file, fileSchema) ?? {};
      return new Map(
        SITES.flatMap((site): [Site, SiteWarning][] => {
          const warning = saved[site];
          if (warning === undefined) {
            return [];
          }
          return [[site, typeof warning === "string" ? withId(site, warning) : warning]];
        }),
      );
    } catch {
      return new Map(SITES.map(unreadable));
    }
  },
  write: (warnings) => {
    writeJsonFile(file, Object.fromEntries(warnings));
  },
});
