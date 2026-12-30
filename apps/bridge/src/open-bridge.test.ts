import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TokenStore } from "@packages/bridge/token";
import { APP_HOST } from "@packages/protocol/address";
import { createMemoryStore, createTestProgram, type TestProgram } from "./test-bridge";

let program: TestProgram;
let blocker: Server | undefined;

const takePort = async (): Promise<number> => {
  const server = createServer();
  blocker = server;
  await new Promise<void>((resolve) => server.listen(0, APP_HOST, resolve));
  const address = server.address();
  return typeof address === "object" && address ? address.port : 0;
};

beforeEach(() => {
  program = createTestProgram();
});

afterEach(async () => {
  await program.close();
  blocker?.close();
  blocker = undefined;
});

describe("bridge", () => {
  it("makes a key at the first start and keeps it", async () => {
    const first = await program.open();
    expect(first.api.status()).toEqual({ state: "on" });
    expect(first.extension.status()).toEqual({ state: "unpaired" });
    const key = await program.stores.tokenStore.read();
    expect(first.api.setup()).toContain(key);
    await first.close();
    await program.open();
    expect(await program.stores.tokenStore.read()).toBe(key);
  });

  it("keeps warnings and accounts over a restart", async () => {
    const first = await program.open();
    first.warnings.lock("flow", "Unusual activity.");
    first.accounts.write(["someone@example.com"]);
    await first.close();
    const second = await program.open();
    expect(second.warnings.read("flow")).toBe("Unusual activity.");
    expect(second.accounts.read()).toEqual(["someone@example.com"]);
  });

  it("takes over the warnings of an older StoryPilot", async () => {
    const legacyWarningsFile = path.join(program.folder, "story-pilot.json");
    writeFileSync(legacyWarningsFile, JSON.stringify({ flow: "Unusual activity." }));
    const bridge = await program.open({ legacyWarningsFile });
    expect(bridge.warnings.read("flow")).toBe("Unusual activity.");
  });

  it("keeps connected apps and their keys over a restart", async () => {
    const first = await program.open();
    const { key } = first.apps.add("Test app", []);
    await first.close();
    const second = await program.open();
    expect(second.apps.find(key)?.name).toBe("Test app");
  });

  it("makes a new token for the commands at each start", async () => {
    const first = await program.open();
    const token = await program.stores.controlStore.read();
    expect(token).toBeDefined();
    await first.close();
    await program.open();
    expect(await program.stores.controlStore.read()).not.toBe(token);
  });

  it("says which port an older program holds", async () => {
    const taken = await takePort();
    await expect(program.open({ extensionPort: taken })).rejects.toThrow(
      `Port ${taken} is taken. Close an older StoryPilot or another tabgate.`,
    );
  });

  it.each(["apiPort", "controlPort"] as const)("says when the %s is taken", async (port) => {
    const taken = await takePort();
    await expect(program.open({ [port]: taken })).rejects.toThrow(`port ${taken}`);
    expect(await program.stores.controlStore.read()).toBeUndefined();
  });

  it("makes no key when the extension cannot be reached", async () => {
    await expect(program.open({ extensionPort: await takePort() })).rejects.toThrow("tabgate");
    expect(await program.stores.tokenStore.read()).toBeUndefined();
  });

  it("does not replace a key that cannot be read", async () => {
    const broken: TokenStore = {
      read: () => Promise.reject(new Error("The keychain is locked.")),
      remove: () => Promise.reject(new Error("Not expected.")),
      write: () => Promise.reject(new Error("Not expected.")),
    };
    await expect(program.open({ tokenStore: broken })).rejects.toThrow("The keychain is locked.");
  });

  it.each(["tokenStore", "controlStore"] as const)(
    "does not start when the %s cannot save",
    async (store) => {
      const full: TokenStore = {
        ...createMemoryStore<string>(),
        write: () => Promise.reject(new Error("The keychain is full.")),
      };
      await expect(program.open({ [store]: full })).rejects.toThrow("The keychain is full.");
    },
  );
});
