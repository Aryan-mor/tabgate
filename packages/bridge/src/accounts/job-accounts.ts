import type { Site } from "../warnings/warning-lock";
import type { UsedUpAccount, UsedUpAccounts } from "./used-up-accounts";

export const NOT_ALLOWED = "None of the requested Google accounts is allowed here.";
const NONE_OPENED = "Flow could not be opened with any of your Google accounts.";

/** What a job asks for, as far as its account goes. */
export interface AccountsWanted {
  /** Narrows the accounts that the person allows, for this job only. */
  accounts?: readonly string[] | undefined;
  site?: Site | undefined;
  /** Accounts that did not open for this request. */
  skipped?: readonly string[] | undefined;
}

/** What the order of a job names. `account` is the one account that a job in Flow runs with. */
export interface ChosenAccounts {
  account?: string | undefined;
  /** An empty list means any account. */
  accounts: readonly string[];
}

export type AccountChoice =
  (ChosenAccounts & { ok: true }) | { ok: false; problem: string; reason: "account" | "usedUp" };

/**
 * The accounts a job may use, where an empty list means any. Undefined when the person allows none
 * of those that were asked for.
 */
const narrowAccounts = (
  allowed: readonly string[],
  wanted: readonly string[] | undefined,
): readonly string[] | undefined => {
  if (!wanted || allowed.length === 0) {
    return wanted ?? allowed;
  }
  const both = wanted.filter((account) => allowed.includes(account));
  return both.length > 0 ? both : undefined;
};

const allUsedUp = (used: readonly UsedUpAccount[]): string => {
  const until = used.map(
    (entry) => `${entry.account} until ${new Date(entry.until * 1000).toISOString()}`,
  );
  return `Every Google account that may be used here reached Flow's usage limit: ${until.join(", ")}. Flow said that nothing was charged. Wait, or add another account.`;
};

/**
 * With a list of the person, a job in Flow runs with its first account that is not used up. Without
 * one there is nothing to move between, and only Flow has this limit.
 */
export const chooseAccounts = (
  allowed: readonly string[],
  usedUp: UsedUpAccounts,
  { accounts, site, skipped = [] }: AccountsWanted,
): AccountChoice => {
  const narrowed = narrowAccounts(allowed, accounts);
  if (!narrowed) {
    return { ok: false, problem: NOT_ALLOWED, reason: "account" };
  }
  if (site !== "flow" || allowed.length === 0) {
    return { accounts: narrowed, ok: true };
  }
  const used = usedUp.list().filter(({ account }) => narrowed.includes(account));
  const free = narrowed.filter((account) => !used.some((entry) => entry.account === account));
  if (free.length === 0) {
    return { ok: false, problem: allUsedUp(used), reason: "usedUp" };
  }
  const account = free.find((candidate) => !skipped.includes(candidate));
  return account === undefined
    ? { ok: false, problem: NONE_OPENED, reason: "account" }
    : { account, accounts: [account], ok: true };
};
