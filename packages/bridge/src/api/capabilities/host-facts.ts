import type { ExtensionStatus } from "../../extension-link/extension-link";
import type { WarningLock } from "../../warnings/warning-lock";

/** What only the program that serves the API knows. */
export interface HostFacts {
  chromeState: () => ExtensionStatus["state"];
  /** The accounts the person allows. An empty list means any. */
  readAccounts: () => readonly string[];
  version: string;
  warnings?: Pick<WarningLock, "read"> | undefined;
}

export const UNKNOWN_HOST: HostFacts = {
  chromeState: () => "unavailable",
  readAccounts: () => [],
  version: "0.0.0",
};
