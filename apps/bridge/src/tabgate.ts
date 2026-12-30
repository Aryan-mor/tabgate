#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { toProblem } from "@packages/bridge/problem";
import { createControlClient } from "./console/control-client";
import { runSubcommand } from "./console/subcommands";
import { launchProgram } from "./run-program";
import { serve } from "./serve";
import { createSystem, type System } from "./system";

const write = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

/** No without a terminal, so that no script installs anything by accident. */
const confirm = async (question: string): Promise<boolean> => {
  if (!process.stdin.isTTY) {
    return false;
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(question);
  terminal.close();
  return answer.trim().toLowerCase() === "y";
};

const command = (system: System, args: string[]): Promise<number> => {
  mkdirSync(system.folder, { recursive: true });
  return runSubcommand(args, {
    autostart: system.autostart,
    client: createControlClient({
      port: system.ports.control,
      readToken: system.controlStore.read,
    }),
    confirm,
    isTerminal: process.stdin.isTTY,
    launchServe: () => launchProgram(process.execPath, [system.scriptFile, "serve"]),
    sleep: (ms) => sleep(ms),
    updates: system.updates,
    userPath: system.userPath,
    version: system.version,
    write,
  });
};

const main = async (args: string[]): Promise<void> => {
  try {
    const system = createSystem(import.meta.url);
    if (args.length === 0 || args[0] === "serve") {
      await serve(system, write);
    } else {
      process.exitCode = await command(system, args);
    }
  } catch (error) {
    write(toProblem(error).problem);
    process.exitCode = 1;
  }
};

void main(process.argv.slice(2));
