import path from "node:path";
import type { AutostartState } from "@packages/control-api/requests";
import type { RunProgram } from "../run-program";

export const RUN_KEY = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`;
const VALUE = "tabgate";

export interface Autostart {
  disable: () => Promise<void>;
  enable: () => Promise<void>;
  status: () => Promise<AutostartState>;
}

interface AutostartOptions {
  nodePath: string;
  platform?: NodeJS.Platform | undefined;
  run: RunProgram;
  scriptPath: string;
  systemRoot?: string | undefined;
}

/** `reg.exe` ends with 1 when there is no such value. */
const isMissing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && error.code === 1;

/** Starts the program when the person signs in to Windows. It never opens the control page. */
export const createAutostart = ({
  nodePath,
  platform = process.platform,
  run,
  scriptPath,
  systemRoot = process.env.SystemRoot ?? String.raw`C:\Windows`,
}: AutostartOptions): Autostart => {
  const system = path.win32.join(systemRoot, "System32");
  const reg = path.win32.join(system, "reg.exe");
  // Through conhost, so that no console window stays open.
  const command = `"${path.win32.join(system, "conhost.exe")}" --headless "${nodePath}" "${scriptPath}" serve`;

  const status = async (): Promise<AutostartState> => {
    if (platform !== "win32") {
      return "unsupported";
    }
    try {
      await run(reg, ["query", RUN_KEY, "/v", VALUE]);
      return "on";
    } catch (error) {
      if (isMissing(error)) {
        return "off";
      }
      throw error;
    }
  };

  const requireWindows = (): void => {
    if (platform !== "win32") {
      throw new Error("Autostart is only there on Windows.");
    }
  };

  return {
    disable: async () => {
      requireWindows();
      if ((await status()) === "on") {
        await run(reg, ["delete", RUN_KEY, "/v", VALUE, "/f"]);
      }
    },
    enable: async () => {
      requireWindows();
      await run(reg, ["add", RUN_KEY, "/v", VALUE, "/t", "REG_SZ", "/d", command, "/f"]);
    },
    status,
  };
};
