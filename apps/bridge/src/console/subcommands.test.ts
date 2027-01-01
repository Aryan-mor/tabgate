import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bridge } from "../open-bridge";
import {
  createTestProgram,
  fakeAutostart,
  fakeUpdates,
  fakeUserPath,
  type TestProgram,
} from "../test-bridge";
import { createControlClient } from "./control-client";
import type { SubcommandContext } from "./subcommand";
import { runSubcommand } from "./subcommands";

let program: TestProgram;
let bridge: Bridge;
let written: string[];
let context: SubcommandContext;

const run = (line: string): Promise<number> => runSubcommand(line.split(" "), context);
const ask = () =>
  bridge.connectRequests.ask({
    challenge: createHash("sha256").update("v").digest("hex"),
    name: "Test app",
    permissions: [],
  });

beforeEach(async () => {
  written = [];
  program = createTestProgram();
  program.shutdown.mockImplementation(() => void bridge.close());
  bridge = await program.open();
  context = {
    autostart: fakeAutostart(),
    client: createControlClient({
      port: bridge.control.port,
      readToken: program.stores.controlStore.read,
    }),
    confirm: () => Promise.resolve(false),
    isTerminal: true,
    launchServe: vi.fn(() => Promise.resolve({ hasExited: () => true })),
    sleep: () => Promise.resolve(),
    updates: fakeUpdates(),
    userPath: fakeUserPath(),
    version: "9.9.9",
    write: (text) => written.push(text),
  };
});

afterEach(async () => {
  await program.close();
});

describe("subcommands", () => {
  it("shows the state of the running program", async () => {
    expect(await run("status --json")).toBe(0);
    expect(JSON.parse(written[0] ?? "")).toMatchObject({
      apps: [],
      learnedRecipes: 0,
      state: "running",
    });
    expect(await run("status")).toBe(0);
    expect(written[1]).toContain("is running at http://127.0.0.1:");
    expect(written[1]).toContain("Learned clicks: 0");
  });

  it("shows and changes the limit of videos", async () => {
    expect(await run("videos")).toBe(0);
    expect(await run("videos limit 2")).toBe(0);
    expect(await run("videos limit many")).toBe(1);
    expect(bridge.videos.budget.limit()).toBe(2);
    expect(written).toEqual([
      "Videos of Flow in this run: 0 of 10",
      "Videos of Flow in this run: 0 of 2",
      "Type: tabgate videos, or tabgate videos limit <0 to 100>.",
    ]);
  });

  it("shows and clears learned clicks", async () => {
    bridge.recipes.record({
      element: { ariaLabel: "Send", tag: "button" },
      goal: "flow_generate",
      pageState: "overlay",
      site: "flow",
    });
    expect(await run("recipes")).toBe(0);
    expect(await run("recipes clear")).toBe(0);
    expect(await run("recipes clear")).toBe(0);
    expect(await run("recipes bad")).toBe(1);
    expect(bridge.recipes.count()).toBe(0);
    expect(written).toEqual([
      "Learned clicks: 1",
      "Cleared 1 learned clicks.",
      "No learned clicks to clear.",
      "Type: tabgate recipes, or tabgate recipes clear.",
    ]);
  });

  it("answers requests, lists programs and removes them", async () => {
    const { code } = ask();
    await run(`allow ${code}`);
    expect(written).toEqual(["Allowed."]);
    const { app } = bridge.apps.add("Other app", []);
    await run("apps");
    expect(written[1]).toContain("Other app");
    await run(`apps revoke ${app.id}`);
    expect(bridge.apps.list()).toEqual([]);
    expect(await run("apps remove missing")).toBe(1);
  });

  it("never lifts a warning, but opens the control page at it", async () => {
    bridge.warnings.lock("flow", "Unusual activity.");
    expect(await run("unlock gemini")).toBe(0);
    expect(program.opened).toHaveLength(0);
    expect(await run("unlock flow")).toBe(0);
    expect(bridge.warnings.read("flow")).toBeDefined();
    expect(program.opened).toHaveLength(1);
    expect(program.opened[0]).toMatch(/\/#ticket=\w+&warning=flow$/);
    expect(written).toEqual([
      "There is no warning of this site.",
      "A warning can only be lifted on tabgate's control page. Look at the site in Chrome, then click Unlock there.",
    ]);
  });

  it("saves accounts", async () => {
    await run("accounts someone@example.com");
    expect(written.at(-1)).toBe("Accounts: someone@example.com");
    await run("accounts all");
    expect(bridge.accounts.read()).toEqual([]);
  });

  it("approves no program and shows no key without a terminal", async () => {
    context.isTerminal = false;
    const { code } = ask();
    for (const line of [`allow ${code}`, "key"]) {
      expect(await run(line)).toBe(1);
    }
    expect(bridge.connectRequests.pending()).toBeDefined();
    expect(written.join("\n")).not.toContain(await program.stores.tokenStore.read());
  });

  it("lifts no warning without a terminal either", async () => {
    context.isTerminal = false;
    bridge.warnings.lock("flow", "Unusual activity.");
    await run("unlock flow");
    expect(bridge.warnings.read("flow")).toBeDefined();
  });

  it("opens the page for the person and for a link", async () => {
    await run("open");
    await run("url tabgate://open");
    expect(program.opened).toHaveLength(2);
    expect(await run("url tabgate://allow")).toBe(1);
    expect(program.opened).toHaveLength(2);
    expect(context.launchServe).not.toHaveBeenCalled();
  });

  it("stops the program, and then says that it is not running", async () => {
    await run("stop");
    expect(written).toEqual(["tabgate stopped."]);
    expect(await run("status")).toBe(1);
    await run("stop");
    expect(await run("pair")).toBe(1);
    expect(written.slice(1)).toEqual([
      "tabgate is not running.",
      "tabgate is not running.",
      "tabgate is not running. Start it with `tabgate start`.",
    ]);
  });

  it("starts the program in the background, and says when that fails", async () => {
    await run("stop");
    expect(await run("start")).toBe(1);
    expect(context.launchServe).toHaveBeenCalledOnce();
    expect(written.at(-1)).toContain("did not start");
  });

  it("turns autostart on and off", async () => {
    await run("autostart on");
    await run("autostart");
    await run("autostart off");
    expect(written).toEqual(["Autostart is on.", "Autostart is on.", "Autostart is off."]);
  });

  it("puts tabgate on the PATH and takes it off", async () => {
    await run("path add");
    await run("path add");
    await run("path remove");
    expect(await run("path")).toBe(1);
    expect(written).toEqual([
      "tabgate is now on your PATH. Open a new terminal.",
      "Your PATH did not need a change.",
      "tabgate left your PATH. Open a new terminal.",
      "Type: tabgate path add, or tabgate path remove.",
    ]);
  });

  it("knows the version and no other command", async () => {
    await run("--version");
    expect(written).toEqual(["9.9.9"]);
    expect(await run("toString")).toBe(1);
  });
});
