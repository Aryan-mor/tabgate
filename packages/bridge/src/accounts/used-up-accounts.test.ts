import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUsedUpAccounts, createUsedUpFile, USED_UP_SECONDS } from "./used-up-accounts";

let folder: string;
let now: number;

const file = (): string => path.join(folder, "used-up-accounts.json");
const open = () => createUsedUpAccounts(createUsedUpFile(file()), () => now);

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "used-up-"));
  now = 1_000_000;
});

afterEach(() => {
  rmSync(folder, { force: true, recursive: true });
});

describe("used-up accounts", () => {
  it("are left alone for a day, also after a restart", () => {
    open().mark("a@example.com", "Usage limit");
    const until = 1000 + USED_UP_SECONDS;
    expect(open().list()).toEqual([{ account: "a@example.com", message: "Usage limit", until }]);
    now = until * 1000 - 1;
    expect(open().list()).toHaveLength(1);
    now = until * 1000;
    expect(open().list()).toEqual([]);
  });

  it("are none without a file that can be read", () => {
    expect(open().list()).toEqual([]);
    writeFileSync(file(), "not json");
    expect(open().list()).toEqual([]);
  });
});
