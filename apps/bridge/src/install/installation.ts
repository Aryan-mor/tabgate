import { existsSync } from "node:fs";
import path from "node:path";

export type Installation = "installed" | "portable" | "source";

interface InstallationOptions {
  env?: NodeJS.ProcessEnv | undefined;
  exists?: ((file: string) => boolean) | undefined;
  platform?: NodeJS.Platform | undefined;
  root: string;
}

/** Only an installed copy is updated by the installer. */
export const detectInstallation = ({
  env = process.env,
  exists = existsSync,
  platform = process.platform,
  root,
}: InstallationOptions): Installation => {
  if (!exists(path.join(root, "tabgate.cmd"))) {
    return "source";
  }
  const local = env.LOCALAPPDATA;
  if (platform !== "win32" || !local) {
    return "portable";
  }
  const installed = path.join(local, "Programs", "tabgate");
  return path.resolve(root).toLowerCase() === path.resolve(installed).toLowerCase()
    ? "installed"
    : "portable";
};
