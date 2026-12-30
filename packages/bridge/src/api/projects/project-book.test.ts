import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flowProjectPathSchema } from "@packages/protocol/flow-project";
import { createProjectBook, createProjectFile, type ProjectBook } from "./project-book";

const flowProject = flowProjectPathSchema.parse("/project/abc");

let folder: string;
let file: string;

const open = (): ProjectBook => createProjectBook(createProjectFile(file));

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "bridge-projects-"));
  file = path.join(folder, "projects.json");
});

afterEach(() => rm(folder, { force: true, recursive: true }));

describe("projects", () => {
  it("are kept over a restart, each for its app", () => {
    open().put("one", "story", flowProject);
    expect(open().find("one", "story")?.flowProject).toBe(flowProject);
    expect(open().find("two", "story")).toBeUndefined();
  });

  it("keep their path when none is given", () => {
    const book = open();
    expect(book.put("one", "story").flowProject).toBeNull();
    book.put("one", "story", flowProject);
    expect(book.put("one", "story").flowProject).toBe(flowProject);
  });

  it("start empty when the file cannot be read", async () => {
    await writeFile(file, "half a fi");
    expect(open().find("one", "story")).toBeUndefined();
  });
});
