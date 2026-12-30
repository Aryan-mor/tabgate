import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
    open().lift("flow");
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
    open().lift("flow");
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

describe("the warnings of an older StoryPilot", () => {
  let legacy: string;

  const start = (): WarningLock =>
    createWarningLock(createWarningFile(file, { importFrom: legacy }));
  const saveLegacy = (warnings: object): Promise<void> =>
    writeFile(legacy, JSON.stringify(warnings));

  beforeEach(() => {
    legacy = path.join(folder, "story-pilot.json");
  });

  it("are taken over at the first start and saved", async () => {
    await saveLegacy({
      flow: "Unusual activity",
      gemini: { id: "old-id", message: "Limit reached" },
    });
    const lock = start();
    expect(lock.read("flow")).toBe("Unusual activity");
    expect(lock.find("gemini")).toEqual({ id: "old-id", message: "Limit reached" });
    expect(open().find("flow")).toEqual(lock.find("flow"));
    expect(open().find("gemini")).toEqual(lock.find("gemini"));
  });

  it("do not come back after they were unlocked", async () => {
    await saveLegacy({ flow: "Unusual activity" });
    start().lift("flow");
    expect(start().read("flow")).toBeUndefined();
  });

  it("are not read again when there was none", async () => {
    await saveLegacy({});
    start();
    await saveLegacy({ flow: "Unusual activity" });
    expect(start().read("flow")).toBeUndefined();
  });

  it("are ignored when tabgate has its own file", async () => {
    open().lock("gemini", "Limit reached");
    await saveLegacy({ flow: "Unusual activity" });
    const lock = start();
    expect(lock.read("flow")).toBeUndefined();
    expect(lock.read("gemini")).toBe("Limit reached");
  });

  it("lock every site when their file cannot be read, until it was unlocked", async () => {
    await writeFile(legacy, "half a fi");
    const lock = start();
    expect(lock.read("flow")).toContain("Look in Flow");
    expect(lock.read("gemini")).toContain("Look in Gemini");
    lock.lift("flow");
    lock.lift("gemini");
    expect(start().read("flow")).toBeUndefined();
    expect(start().read("gemini")).toBeUndefined();
  });

  it("hold when they cannot be saved", async () => {
    await saveLegacy({ flow: "Unusual activity" });
    file = path.join(folder, "gone", "warnings.json");
    expect(start().read("flow")).toBe("Unusual activity");
  });

  it("stay in their file as they were", async () => {
    const text = JSON.stringify({ flow: "Unusual activity" });
    await writeFile(legacy, text);
    const lock = start();
    lock.lock("gemini", "Limit reached");
    lock.lift("flow");
    expect(await readFile(legacy, "utf8")).toBe(text);
  });
});
