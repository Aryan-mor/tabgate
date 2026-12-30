import type { Autostart } from "../autostart/autostart";
import type { UserPath } from "../install/user-path";
import type { Updates } from "../update/updates";
import type { RunningOptions } from "./running";

export interface SubcommandContext extends RunningOptions {
  autostart: Autostart;
  /** Asks a yes-or-no question in the terminal. */
  confirm: (question: string) => Promise<boolean>;
  /** A person types the command. */
  isTerminal: boolean;
  updates: Updates;
  userPath: UserPath;
  version: string;
  write: (text: string) => void;
}

/** What one subcommand gets. It returns the exit code. */
export type Subcommand = (context: SubcommandContext, args: string[]) => Promise<number>;

/** A command that lifts a protection is only taken from a person at a terminal. */
export const requireTerminal = ({ isTerminal }: SubcommandContext): void => {
  if (!isTerminal) {
    throw new Error("Type this in a terminal, or use the control page.");
  }
};
