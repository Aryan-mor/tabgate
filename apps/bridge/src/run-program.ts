import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

/** Runs a program without a shell and returns what it wrote. */
export type RunProgram = (file: string, args: readonly string[]) => Promise<string>;

/** Starts a program that goes on after this one ends. */
export type LaunchProgram = (
  file: string,
  args: readonly string[],
) => Promise<{ hasExited: () => boolean }>;

const execute = promisify(execFile);

export const runProgram: RunProgram = async (file, args) => {
  const { stdout } = await execute(file, [...args], { windowsHide: true });
  return stdout;
};

export const launchProgram: LaunchProgram = (file, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(file, [...args], { detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve({ hasExited: () => child.exitCode !== null });
    });
  });
