import { describe, expect, it, vi } from "vitest";
import type { RunProgram } from "../run-program";
import { addEntry, createUserPath, removeEntry } from "./user-path";

const FOLDER = String.raw`C:\Users\someone\AppData\Local\Programs\tabgate`;
const OTHERS = String.raw`%USERPROFILE%\bin;C:\Tööls`;

const saved = (value: string, kind = "ExpandString"): string =>
  `${kind} ${Buffer.from(value).toString("base64")}\r\n`;

/** A registry that answers the read with `output`, and keeps what is written. */
const userPath = (output: string, hasCommand = true) => {
  const run = vi.fn<RunProgram>((_file, args) =>
    Promise.resolve(args.at(-1)?.includes("SetValue") ? "" : output),
  );
  const path = createUserPath({
    exists: () => hasCommand,
    folder: FOLDER,
    platform: "win32",
    run,
    systemRoot: String.raw`C:\Windows`,
  });
  const written = (): string | undefined => {
    const script = run.mock.calls[1]?.[1].at(-1) ?? "";
    const encoded = /FromBase64String\('([^']*)'\)/.exec(script)?.[1];
    return encoded === undefined ? undefined : Buffer.from(encoded, "base64").toString("utf8");
  };
  return { ...path, run, written };
};

describe("entries of PATH", () => {
  it("adds the folder once and leaves the rest as it is", () => {
    expect(addEntry(OTHERS, FOLDER)).toBe(`${OTHERS};${FOLDER}`);
    expect(addEntry(`${OTHERS};`, FOLDER)).toBe(`${OTHERS};${FOLDER}`);
    expect(addEntry("", FOLDER)).toBe(FOLDER);
    expect(addEntry(`${FOLDER.toUpperCase()}\\;${OTHERS}`, FOLDER)).toBeUndefined();
  });

  it("removes only the folder", () => {
    expect(removeEntry(`${OTHERS};"${FOLDER}\\";D:\\x`, FOLDER)).toBe(`${OTHERS};D:\\x`);
    expect(removeEntry(`${FOLDER}-other;${OTHERS}`, FOLDER)).toBeUndefined();
  });
});

describe("the PATH of the user", () => {
  it("keeps the kind of the value and every character", async () => {
    const path = userPath(saved(OTHERS, "String"));
    await expect(path.add()).resolves.toBe(true);
    expect(path.written()).toBe(`${OTHERS};${FOLDER}`);
    expect(path.run.mock.calls[1]?.[1].at(-1)).toContain("$value, 'String')");
    expect(path.run.mock.calls[0]?.[0]).toBe(
      String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`,
    );
  });

  it("starts a PATH when there is none", async () => {
    const path = userPath("");
    await path.add();
    expect(path.written()).toBe(FOLDER);
  });

  it("writes nothing when nothing changes", async () => {
    const path = userPath(saved(OTHERS));
    await expect(path.remove()).resolves.toBe(false);
    expect(path.run).toHaveBeenCalledOnce();
  });

  it("never replaces what it did not understand", async () => {
    const path = userPath("Something else");
    await expect(path.add()).rejects.toThrow("not changed");
    expect(path.run).toHaveBeenCalledOnce();
  });

  it("takes only a packaged copy", async () => {
    const path = userPath(saved(OTHERS), false);
    await expect(path.add()).rejects.toThrow("tabgate.cmd");
    expect(path.run).not.toHaveBeenCalled();
  });
});
