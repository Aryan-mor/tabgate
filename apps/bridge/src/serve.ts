import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { apiUrl } from "@packages/bridge/api/address";
import { pairingSchema } from "@packages/bridge/extension-link/pairing";
import { toProblem } from "@packages/bridge/problem";
import { tokenSchema } from "@packages/bridge/token";
import { describeExtension } from "./console/describe";
import { readCommands } from "./console/read-commands";
import { createReport } from "./console/report";
import { runCommand } from "./console/run-command";
import { createPageOpener } from "./control/open-page";
import { createKeychainStore } from "./keychain-store";
import { openBridge, type Bridge } from "./open-bridge";
import { runProgram } from "./run-program";
import type { System } from "./system";

const HOUR_MS = 60 * 60 * 1000;

const manifestSchema = z.object({ version: z.string() });

/** The version of the extension that came with this copy. */
const extensionVersion = (folder: string | undefined): string | undefined => {
  if (!folder) {
    return undefined;
  }
  try {
    const text = readFileSync(path.join(folder, "manifest.json"), "utf8");
    return manifestSchema.parse(JSON.parse(text)).version;
  } catch {
    return undefined;
  }
};

const takeCommands = (bridge: Bridge, quit: () => void, write: (text: string) => void): void => {
  const takes = readCommands(process.stdin, {
    onEnd: quit,
    onLine: async (line) => {
      if (line.trim() === "quit") {
        quit();
        return;
      }
      await runCommand(line, bridge, write);
    },
  });
  write(takes ? 'Type "help" for the commands.' : "No terminal, so no commands are read.");
};

const checkForUpdates = ({ paths, updates }: System): void => {
  // Never a reason to stop: without a saved state there is just no notice.
  const attempt = async (): Promise<void> => {
    updates.noteExtension(extensionVersion(paths.extensionFolder));
    await updates.checkIfDue();
  };
  const check = (): void => {
    attempt().catch(() => undefined);
  };
  check();
  setInterval(check, HOUR_MS).unref();
};

/** Runs tabgate in this process until it is told to end. */
export const serve = async (system: System, write: (text: string) => void): Promise<void> => {
  const report = createReport(write);
  let bridge: Bridge | undefined;
  let closing: Promise<void> | undefined;
  const quit = (): void => {
    closing ??= (bridge?.close() ?? Promise.resolve()).finally(() => process.exit(0));
  };
  try {
    bridge = await openBridge({
      apiPort: system.ports.api,
      autostart: system.autostart,
      controlPort: system.ports.control,
      controlStore: system.controlStore,
      extensionFolder: system.paths.extensionFolder,
      extensionPort: system.ports.extension,
      folder: system.folder,
      legacyWarningsFile: system.legacyWarningsFile,
      masterKeyStore: createKeychainStore("master-key", tokenSchema),
      openPage: createPageOpener(runProgram),
      pageFolder: system.paths.controlFolder,
      pairingStore: createKeychainStore("extension-pairing", pairingSchema),
      report,
      shutdown: quit,
      tokenStore: createKeychainStore("api-key", tokenSchema),
      updates: system.updates,
    });
  } catch (error) {
    write(toProblem(error).problem);
    process.exitCode = 1;
    return;
  }
  // SIGHUP also arrives when the window of the terminal is closed.
  for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"]) {
    process.on(signal, quit);
  }
  write(`tabgate is running. Programs on this computer reach it at ${apiUrl(system.ports.api)}`);
  write('Open the control page with "tabgate open".');
  write(describeExtension(bridge.extension.status()));
  takeCommands(bridge, quit, write);
  report.warnings(bridge.warnings);
  checkForUpdates(system);
};
