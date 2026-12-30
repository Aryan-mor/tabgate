import { describe, expect, it, vi } from "vitest";
import { createPageOpener } from "./open-page";

const URL_WITH_TICKET = "http://127.0.0.1:1/#ticket=ab&c";

describe("page opener", () => {
  it.each([
    ["win32", "rundll32.exe", ["url.dll,FileProtocolHandler", URL_WITH_TICKET]],
    ["darwin", "open", [URL_WITH_TICKET]],
    ["linux", "xdg-open", [URL_WITH_TICKET]],
  ] as const)("hands the address as one argument on %s", async (platform, file, args) => {
    const run = vi.fn(() => Promise.resolve(""));
    await createPageOpener(run, platform)(URL_WITH_TICKET);
    expect(run).toHaveBeenCalledWith(file, args);
  });
});
