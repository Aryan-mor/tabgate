import { toProblem } from "@packages/bridge/problem";
import { ACCESS_SUBCOMMANDS } from "./access-subcommands";
import { PROGRAM_SUBCOMMANDS } from "./program-subcommands";
import type { Subcommand, SubcommandContext } from "./subcommand";

export const USAGE = `Usage: tabgate <command>
  (none), serve             run in this terminal
  start, stop               run in the background, or end it
  status [--json]           state, connected programs and warnings
  open                      start if needed and open the control page
  pair, unpair              the Chrome extension
  apps [remove <id>]        connected programs
  allow <code>, deny <code> answer a program that asks to connect
  accounts [emails|all]     the Google accounts to use
  recipes [clear]           show or clear learned clicks
  videos [limit <n>]        videos of Flow per run, which cost credits
  unlock flow|gemini        show a warning on the control page, where you can lift it
  key [new]                 show what a program needs, or make a new key
  autostart on|off|status   start when you sign in to Windows
  path add|remove           use "tabgate" by name; the installer does this
  update [check]            look for a new version and install it
  version, help`;

const SUBCOMMANDS: Readonly<Record<string, Subcommand>> = {
  ...ACCESS_SUBCOMMANDS,
  ...PROGRAM_SUBCOMMANDS,
  help: ({ write }) => {
    write(USAGE);
    return Promise.resolve(0);
  },
  version: ({ version, write }) => {
    write(version);
    return Promise.resolve(0);
  },
};

const ALIASES: Readonly<Record<string, string>> = { "--help": "help", "--version": "version" };

/** Runs one command of the command line and returns its exit code. A failure is written. */
export const runSubcommand = async (
  [word = "", ...args]: string[],
  context: SubcommandContext,
): Promise<number> => {
  const name = ALIASES[word] ?? word;
  const command = Object.hasOwn(SUBCOMMANDS, name) ? SUBCOMMANDS[name] : undefined;
  if (!command) {
    context.write(`There is no such command.\n${USAGE}`);
    return 1;
  }
  try {
    return await command(context, args);
  } catch (error) {
    context.write(toProblem(error).problem);
    return 1;
  }
};
