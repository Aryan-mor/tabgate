import { describe, expect, it } from "vitest";
import { flowProjectPathSchema } from "@packages/protocol/flow-project";
import { projectFor, withChosen, withOpened, type KeptProject } from "./kept-project";

const path = (name: string) => flowProjectPathSchema.parse(`/project/${name}`);
const A = "a@example.com";
const B = "b@example.com";

describe("the Flow projects of one target", () => {
  /** As an older version saved it. */
  const old: KeptProject = { flowProject: path("old") };

  it("lets every account try a project whose account is not known", () => {
    expect(projectFor(old, A)).toBe(path("old"));
    expect(projectFor(old, B)).toBe(path("old"));
  });

  it("gives a project to the account that opened it", () => {
    const opened = withOpened(old, path("old"), A);
    expect(projectFor(opened, A)).toBe(path("old"));
    expect(projectFor(opened, B)).toBeUndefined();
  });

  it("keeps the old project when another account got a new one first", () => {
    const opened = withOpened(old, path("new"), A);
    expect(projectFor(opened, A)).toBe(path("new"));
    expect(projectFor(opened, B)).toBe(path("old"));
  });

  it("keeps the project of each account", () => {
    const both = withOpened(withOpened(old, path("a"), A), path("b"), B);
    expect(projectFor(both, A)).toBe(path("a"));
    expect(projectFor(both, B)).toBe(path("b"));
    expect(projectFor(both, undefined)).toBe(path("b"));
  });

  it("lets a project that an app chooses win, once no account is known to have it", () => {
    const both = withOpened(withOpened(old, path("a"), A), path("b"), B);
    expect(projectFor(withChosen(both, path("a")), B)).toBe(path("b"));
    expect(projectFor(withChosen(both, path("chosen")), A)).toBe(path("chosen"));
    expect(projectFor(withChosen(both, path("chosen")), B)).toBe(path("chosen"));
  });

  it("stays as before while no account is known", () => {
    expect(withOpened(old, path("next"), undefined)).toEqual({ flowProject: path("next") });
    expect(withChosen(old, path("next"))).toEqual({ flowProject: path("next") });
  });
});
