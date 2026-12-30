import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppFile } from "./app-file";

let folder: string;
const file = (): string => path.join(folder, "apps.json");
const app = { createdAt: 5, id: "0123456789abcdef", name: "Test app", permissions: [] };

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "tabgate-apps-"));
});

afterEach(() => {
  rmSync(folder, { force: true, recursive: true });
});

describe("app file", () => {
  it("has no app without a file", () => {
    expect(createAppFile(file()).read()).toEqual([]);
  });

  it("keeps the apps with the names of the file", () => {
    createAppFile(file()).write([app]);
    expect(JSON.parse(readFileSync(file(), "utf8"))).toEqual([
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the file
      { created_at: 5, id: app.id, name: app.name, permissions: [] },
    ]);
    expect(createAppFile(file()).read()).toEqual([app]);
  });

  it("keeps an app that was saved with a permission that no longer exists", () => {
    const saved = { ...app, permissions: ["retired.permission"] };
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the file
    writeFileSync(file(), JSON.stringify([{ ...saved, created_at: app.createdAt }]));
    expect(createAppFile(file()).read()).toEqual([app]);
  });

  it("connects no app when the file is damaged", () => {
    writeFileSync(file(), "{ broken");
    expect(createAppFile(file()).read()).toEqual([]);
  });
});
