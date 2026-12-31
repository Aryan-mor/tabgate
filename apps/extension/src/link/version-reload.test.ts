import { describe, expect, it, vi } from "vitest";
import { createVersionReloader, isNewerVersion, parseVersion } from "./version-reload";

const createMemoryStore = (initial?: string) => {
  let value = initial;
  return {
    get value() {
      return value;
    },
    read: vi.fn(() => Promise.resolve(value)),
    remove: vi.fn(() => {
      value = undefined;
      return Promise.resolve();
    }),
    write: vi.fn((next: string) => {
      value = next;
      return Promise.resolve();
    }),
  };
};

describe("version-reload", () => {
  it("parses and compares major.minor.patch versions", () => {
    expect(parseVersion("0.4.2")).toEqual([0, 4, 2]);
    expect(parseVersion("0.4")).toBeUndefined();
    expect(isNewerVersion("0.4.2", "0.4.1")).toBe(true);
    expect(isNewerVersion("0.5.0", "0.4.9")).toBe(true);
    expect(isNewerVersion("1.0.0", "0.9.9")).toBe(true);
    expect(isNewerVersion("0.4.1", "0.4.1")).toBe(false);
    expect(isNewerVersion("0.4.0", "0.4.1")).toBe(false);
    expect(isNewerVersion("invalid", "0.4.1")).toBe(false);
  });

  it("reloads once when bridge reports a newer version and avoids reload loops", async () => {
    const store = createMemoryStore();
    const reload = vi.fn();
    const handle = createVersionReloader({ currentVersion: "0.4.1", reload, store });

    expect(await handle("0.4.2")).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.value).toBe("0.4.2");

    expect(await handle("0.4.2")).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("clears the attempt marker when bridge and extension match", async () => {
    const store = createMemoryStore("0.4.2");
    const reload = vi.fn();
    const handle = createVersionReloader({ currentVersion: "0.4.2", reload, store });

    expect(await handle("0.4.2")).toBe(false);
    expect(store.remove).toHaveBeenCalledTimes(1);
    expect(store.value).toBeUndefined();
    expect(reload).not.toHaveBeenCalled();
  });

  it("ignores undefined or older bridge versions", async () => {
    const store = createMemoryStore();
    const reload = vi.fn();
    const handle = createVersionReloader({ currentVersion: "0.4.2", reload, store });

    expect(await handle(undefined)).toBe(false);
    expect(await handle("0.4.1")).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
