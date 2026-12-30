import { existsSync } from "node:fs";
import path from "node:path";

export interface PackagePaths {
  controlFolder: string;
  extensionFolder: string | undefined;
  /** The folder that holds `app` in a package. */
  root: string;
}

/** The folders next to the script: of a package first, then of a source checkout. */
export const packagePaths = (
  scriptFile: string,
  exists: (folder: string) => boolean = existsSync,
): PackagePaths => {
  const app = path.dirname(scriptFile);
  const packagedPage = path.join(app, "control");
  const sourcePage = path.join(app, "..", "..", "control", "dist");
  return {
    controlFolder: [packagedPage, sourcePage].find((folder) => exists(folder)) ?? packagedPage,
    extensionFolder: [
      path.join(app, "..", "extension"),
      path.join(app, "..", "..", "extension", "dist"),
    ].find((folder) => exists(folder)),
    root: path.dirname(app),
  };
};
