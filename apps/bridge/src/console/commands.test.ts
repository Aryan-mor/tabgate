import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountsFile } from "@packages/bridge/accounts-file";
import { createUsedUpAccounts } from "@packages/bridge/accounts/used-up-accounts";
import { createAppBook } from "@packages/bridge/api/apps/app-book";
import { createConnectRequests } from "@packages/bridge/api/connect/connect-requests";
import { createVideoBudget } from "@packages/bridge/api/video-budget";
import { createRecipeBook } from "@packages/bridge/recipes/recipe-book";
import { createWarningLock } from "@packages/bridge/warnings/warning-lock";
import type { Bridge } from "../open-bridge";
import { readCommands } from "./read-commands";
import { runCommand } from "./run-command";

const written: string[] = [];
const write = (text: string): void => {
  written.push(text);
};

let bridge: Bridge;

const run = (line: string): Promise<void> => runCommand(line, bridge, write);

beforeEach(() => {
  written.length = 0;
  let saved: string[] = [];
  bridge = {
    accounts: {
      ...createAccountsFile("unused", "unused"),
      read: () => saved,
      write: (accounts) => {
        saved = accounts;
      },
    },
    api: {
      activity: () => ({ running: undefined, waiting: 0 }),
      close: vi.fn(),
      port: () => 1,
      renewToken: vi.fn(() => Promise.resolve({ state: "on" as const })),
      setup: () => "Base URL: here",
      status: () => ({ state: "on" }),
      stop: vi.fn(),
      turnOff: vi.fn(),
      turnOn: vi.fn(),
    },
    apps: createAppBook(),
    close: vi.fn(),
    connectRequests: createConnectRequests(),
    control: { close: vi.fn(), port: 0, showPage: vi.fn(() => Promise.resolve()) },
    extension: {
      close: vi.fn(),
      port: 0,
      sendRecipes: vi.fn(),
      startPairing: () => ({ code: "123456", expiresAt: 0 }),
      status: () => ({ state: "offline" }),
      unpair: vi.fn(() => Promise.resolve()),
    },
    recipes: createRecipeBook(),
    usedUp: createUsedUpAccounts(),
    videos: { budget: createVideoBudget(), limit: { read: () => 10, write: vi.fn() } },
    warnings: createWarningLock(),
  };
});

describe("commands", () => {
  it("shows the code, the setup text and the state", async () => {
    await run("pair");
    await run("setup");
    await run("status");
    expect(written.join("\n")).toContain("123456");
    expect(written).toContain("Base URL: here");
    expect(written).toContain("Chrome extension: paired, waiting for Chrome");
    expect(written).toContain("Learned clicks: 0");
  });

  it("shows and clears learned clicks", async () => {
    bridge.recipes.record({
      element: { ariaLabel: "Arrow", tag: "button" },
      goal: "flow_generate",
      pageState: "overlay",
      site: "flow",
    });
    await run("recipes");
    await run("recipes clear");
    await run("recipes clear");
    await run("recipes bad");
    expect(written).toEqual([
      "Learned clicks: 1",
      "Cleared 1 learned clicks.",
      "No learned clicks to clear.",
      "Type: recipes, or recipes clear.",
    ]);
  });

  it("renews the key only for the two words", async () => {
    await run("  new   key ");
    expect(bridge.api.renewToken).toHaveBeenCalledOnce();
    await run("new");
    expect(bridge.api.renewToken).toHaveBeenCalledOnce();
  });

  it("never lifts a warning, but shows it on the control page", async () => {
    bridge.warnings.lock("flow", "Unusual activity.");
    await run("unlock");
    await run("unlock gemini");
    expect(bridge.control.showPage).not.toHaveBeenCalled();
    await run("unlock flow");
    expect(bridge.warnings.read("flow")).toBeDefined();
    expect(bridge.control.showPage).toHaveBeenCalledExactlyOnceWith(false, "flow");
    expect(written).toEqual([
      "Type: unlock flow, or unlock gemini.",
      "There is no warning of this site.",
      "A warning can only be lifted on tabgate's control page. Look at the site in Chrome, then click Unlock there.",
    ]);
  });

  it("saves only email addresses as accounts", async () => {
    await run("accounts Someone@Example.com other@example.com");
    expect(bridge.accounts.read()).toEqual(["someone@example.com", "other@example.com"]);
    await run("accounts nobody");
    expect(bridge.accounts.read()).toHaveLength(2);
    await run("accounts all");
    expect(bridge.accounts.read()).toEqual([]);
  });

  it("answers a program that asks to connect, and opens the page", async () => {
    const { code } = bridge.connectRequests.ask({ challenge: "a", name: "App", permissions: [] });
    await run("allow none");
    await run(`allow ${code}`);
    await run("open");
    expect(written).toEqual(["No request with that code is open.", "Allowed."]);
    expect(bridge.control.showPage).toHaveBeenCalledWith(true);
  });

  it("answers an unknown word and writes a failure", async () => {
    await run("toString");
    bridge.api.setup = () => {
      throw new Error("Broken.");
    };
    await run("setup");
    expect(written).toEqual(['There is no such command. Type "help".', "Broken."]);
  });
});

describe("reading commands", () => {
  it("reads nothing without a terminal", async () => {
    const input = new PassThrough();
    const onLine = vi.fn(() => Promise.resolve());
    expect(readCommands(input, { onEnd: vi.fn(), onLine })).toBe(false);
    input.end("unlock flow\n");
    await new Promise((resolve) => setImmediate(resolve));
    expect(onLine).not.toHaveBeenCalled();
  });

  it("reads lines from a terminal", async () => {
    const input = Object.assign(new PassThrough(), { isTTY: true });
    const onLine = vi.fn(() => Promise.resolve());
    const onEnd = vi.fn();
    expect(readCommands(input, { onEnd, onLine })).toBe(true);
    input.end("status\n");
    await vi.waitFor(() => {
      expect(onEnd).toHaveBeenCalled();
      expect(onLine).toHaveBeenCalledWith("status");
    });
  });
});
