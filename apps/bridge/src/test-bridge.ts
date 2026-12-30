import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";
import type { Pairing } from "@packages/bridge/extension-link/pairing";
import type { AutostartState } from "@packages/control-api/requests";
import type { Autostart } from "./autostart/autostart";
import type { UserPath } from "./install/user-path";
import { openBridge, type Bridge, type BridgeOptions } from "./open-bridge";
import type { Updates } from "./update/updates";

export const createMemoryStore = <Value>() => {
  let saved: undefined | Value;
  return {
    read: () => Promise.resolve(saved),
    remove: () => {
      saved = undefined;
      return Promise.resolve();
    },
    write: (value: Value) => {
      saved = value;
      return Promise.resolve();
    },
  };
};

export const fakeAutostart = (): Autostart => {
  let state: AutostartState = "off";
  const set = (next: AutostartState) => () => {
    state = next;
    return Promise.resolve();
  };
  return { disable: set("off"), enable: set("on"), status: () => Promise.resolve(state) };
};

export const fakeUserPath = (): UserPath => {
  let isThere = false;
  const set = (next: boolean) => () => {
    const isChanged = isThere !== next;
    isThere = next;
    return Promise.resolve(isChanged);
  };
  return { add: set(true), remove: set(false) };
};

export const fakeUpdates = (): Updates => ({
  check: vi.fn(() => Promise.resolve()),
  checkIfDue: vi.fn(() => Promise.resolve()),
  dismissExtensionNotice: vi.fn(),
  install: vi.fn(() => Promise.resolve()),
  noteExtension: vi.fn(),
  setAutomatic: vi.fn(),
  view: () => ({
    available: null,
    canInstall: false,
    checkAutomatically: true,
    checkedAt: null,
    isExtensionChanged: false,
    problem: null,
  }),
});

/** For tests: a whole program on free ports, with its data in a temporary folder. */
export const createTestProgram = () => {
  const folder = mkdtempSync(path.join(tmpdir(), "tabgate-"));
  const pageFolder = path.join(folder, "page");
  const opened: string[] = [];
  const stores = {
    controlStore: createMemoryStore<string>(),
    masterKeyStore: createMemoryStore<string>(),
    pairingStore: createMemoryStore<Pairing>(),
    tokenStore: createMemoryStore<string>(),
  };
  const shutdown = vi.fn<() => void>();
  let bridge: Bridge | undefined;

  return {
    close: async () => {
      await bridge?.close();
      bridge = undefined;
      rmSync(folder, { force: true, recursive: true });
    },
    folder,
    open: async (changes: Partial<BridgeOptions> = {}): Promise<Bridge> => {
      bridge = await openBridge({
        ...stores,
        apiPort: 0,
        autostart: fakeAutostart(),
        controlPort: 0,
        extensionPort: 0,
        folder,
        openPage: (url) => {
          opened.push(url);
          return Promise.resolve();
        },
        pageFolder,
        shutdown,
        updates: fakeUpdates(),
        ...changes,
      });
      return bridge;
    },
    /** The addresses of the control page that were opened. */
    opened,
    pageFolder,
    shutdown,
    stores,
    writePage: (name: string, text: string): void => {
      writeFileSync(path.join(pageFolder, name), text);
    },
  };
};

export type TestProgram = ReturnType<typeof createTestProgram>;
