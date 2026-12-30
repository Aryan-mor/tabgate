import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const works = (file: string, args: string[]): boolean => {
  try {
    execFileSync(file, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

/** On Windows the bash of Git, because the one of the system runs in another Linux. */
const findBash = (): string | undefined => {
  if (process.platform !== "win32") {
    return "bash";
  }
  try {
    const exec = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();
    const bash = path.resolve(exec, "../../../bin/bash.exe");
    return existsSync(bash) ? bash : undefined;
  } catch {
    return undefined;
  }
};

/** Undefined when the program is not on this computer. */
export const findPrograms = (): Record<"curl" | "python" | "typescript", string | undefined> => {
  const bash = findBash();
  const hasCurl = bash && works(bash, ["-c", "curl --version && openssl version"]);
  return {
    curl: hasCurl ? bash : undefined,
    python: ["python3", "python"].find((name) => works(name, ["--version"])),
    typescript: process.execPath,
  };
};
