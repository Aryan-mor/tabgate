import type { RunProgram } from "../run-program";

export type OpenPage = (url: string) => Promise<void>;

const command = (platform: NodeJS.Platform, url: string): [string, string[]] => {
  if (platform === "win32") {
    // Without a shell, so nothing in the address is read as a command.
    return ["rundll32.exe", ["url.dll,FileProtocolHandler", url]];
  }
  return [platform === "darwin" ? "open" : "xdg-open", [url]];
};

/** Opens a page in the browser of the person. */
export const createPageOpener =
  (run: RunProgram, platform: NodeJS.Platform = process.platform): OpenPage =>
  async (url) => {
    await run(...command(platform, url));
  };
