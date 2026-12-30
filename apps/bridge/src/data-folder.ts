import { homedir } from "node:os";
import path from "node:path";

/** Where this system keeps the data of the program with this name. */
const folderOf = (
  name: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
): string => {
  if (platform === "win32") {
    return path.join(env.APPDATA ?? path.join(home, "AppData", "Roaming"), name);
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", name);
  }
  return path.join(env.XDG_CONFIG_HOME ?? path.join(home, ".config"), name);
};

/** Where tabgate keeps its data. */
export const dataFolder = (
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): string => folderOf("tabgate", platform, env, home);

/** Where StoryPilot 0.1.13 and older saved the warnings, when tabgate was still a part of it. */
export const legacyStoryPilotWarningsFile = (
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): string => path.join(folderOf("StoryPilot", platform, env, home), "warnings.json");
