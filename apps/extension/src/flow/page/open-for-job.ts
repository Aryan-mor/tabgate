import { checkAccount } from "../../page/account";
import type { FlowPageMessage } from "../flow-messages";
import { openProject } from "./open-project";

/** Checks the account and opens the project, which every job in Flow does first. */
export const openForJob = async (
  accounts: readonly string[],
  send: (message: FlowPageMessage) => void,
  signal: AbortSignal,
): Promise<void> => {
  // Before the project, because a new one must not appear in an account that is not allowed.
  await checkAccount("Flow", accounts, signal);
  try {
    send({ path: await openProject(signal), type: "projectOpened" });
  } catch (error) {
    send({ type: "projectMissing" });
    throw error;
  }
};
