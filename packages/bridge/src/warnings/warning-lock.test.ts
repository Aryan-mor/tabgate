import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWarningFile } from "./warning-file";
import { createWarningLock, type WarningLock } from "./warning-lock";

let folder: string;
let file: string;

const open = (): WarningLock => createWarningLock(createWarningFile(file));

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "bridge-warnings-"));
  file = path.join(folder, "warnings.json");
});

afterEach(() => rm(folder, { force: true, recursive: true }));

describe("warning lock", () => {
  it("is still locked after a restart, until it was unlocked", () => {
    expect(open().read("flow")).toBeUndefined();
    open().lock("flow", "Unusual activity");
    expect(open().read("flow")).toBe("Unusual activity");
    expect(open().read("gemini")).toBeUndefined();
    open().unlock("flow");
    expect(open().read("flow")).toBeUndefined();
  });

  it("locks every site when the file cannot be read", async () => {
    await writeFile(file, "half a fi");
    const lock = open();
    expect(lock.read("flow")).toContain("Look in Flow");
    expect(lock.read("gemini")).toContain("Look in Gemini");
  });

  it("holds when it cannot be saved", () => {
    file = path.join(folder, "gone", "warnings.json");
    const lock = open();
    lock.lock("gemini", "Limit reached");
    expect(lock.read("gemini")).toBe("Limit reached");
  });
});

describe("the id of a warning", () => {
  it("stays over a restart and is new for a newer warning", () => {
    open().lock("flow", "Unusual activity");
    const first = open().find("flow");
    expect(open().find("flow")).toEqual(first);
    open().unlock("flow");
    open().lock("flow", "Unusual activity");
    expect(open().find("flow")?.id).not.toBe(first?.id);
  });

  it("is given to a warning that an earlier version saved", async () => {
    await writeFile(file, JSON.stringify({ flow: "Unusual activity" }));
    const warning = open().find("flow");
    expect(warning?.message).toBe("Unusual activity");
    expect(warning?.id).toMatch(/^[0-9a-f]{32}$/);
    expect(open().find("flow")).toEqual(warning);
    expect(open().read("gemini")).toBeUndefined();
  });
});
