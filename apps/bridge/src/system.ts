import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tokenSchema } from "@packages/bridge/token";
import manifest from "../package.json" with { type: "json" };
import { createAutostart, type Autostart } from "./autostart/autostart";
import { dataFolder, legacyStoryPilotWarningsFile } from "./data-folder";
import { detectInstallation } from "./install/installation";
import { packagePaths, type PackagePaths } from "./install/paths";
import { createUserPath, type UserPath } from "./install/user-path";
import { createKeychainStore } from "./keychain-store";
import { readPorts, type Ports } from "./ports";
import { launchProgram, runProgram } from "./run-program";
import { createUpdateFile } from "./update/update-file";
import { createUpdates, type Updates } from "./update/updates";

/** What the program uses of this computer. */
export interface System {
  autostart: Autostart;
  controlStore: ReturnType<typeof createKeychainStore<typeof tokenSchema>>;
  folder: string;
  legacyWarningsFile: string;
  paths: PackagePaths;
  ports: Ports;
  scriptFile: string;
  updates: Updates;
  userPath: UserPath;
  version: string;
}

export const createSystem = (moduleUrl: string): System => {
  const scriptFile = fileURLToPath(moduleUrl);
  const paths = packagePaths(scriptFile);
  const folder = dataFolder();
  return {
    autostart: createAutostart({
      nodePath: process.execPath,
      run: runProgram,
      scriptPath: scriptFile,
    }),
    controlStore: createKeychainStore("control", tokenSchema),
    folder,
    legacyWarningsFile: legacyStoryPilotWarningsFile(),
    paths,
    ports: readPorts(),
    scriptFile,
    updates: createUpdates({
      current: manifest.version,
      downloadRoot: tmpdir(),
      fetcher: fetch,
      file: createUpdateFile(path.join(folder, "updates.json")),
      installation: detectInstallation({ root: paths.root }),
      launch: launchProgram,
    }),
    userPath: createUserPath({ folder: paths.root, run: runProgram }),
    version: manifest.version,
  };
};
