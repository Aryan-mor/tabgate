import { z } from "zod";
import { readJsonFile, writeJsonFile } from "../json-file";

/**
 * How long an account is left alone after its usage limit, in seconds. Flow does not say when the
 * limit resets, so this is a day: a try that is too early is charged nothing.
 */
export const USED_UP_SECONDS = 24 * 60 * 60;

const usedUpSchema = z.object({
  account: z.string(),
  /** What Flow said. */
  message: z.string(),
  /** In seconds since 1970. */
  until: z.number(),
});
export type UsedUpAccount = z.infer<typeof usedUpSchema>;

/** Where the host keeps them, so that they are still known after a restart. */
export interface UsedUpStore {
  read: () => readonly UsedUpAccount[];
  write: (accounts: readonly UsedUpAccount[]) => void;
}

/** Keeps them in a JSON file. Without a readable one, no account counts as used up. */
export const createUsedUpFile = (file: string): UsedUpStore => ({
  read: () => {
    try {
      return readJsonFile(file, z.array(usedUpSchema)) ?? [];
    } catch {
      return [];
    }
  },
  write: (accounts) => {
    writeJsonFile(file, accounts);
  },
});

/** The accounts that reached their usage limit of Flow. */
export interface UsedUpAccounts {
  /** Only those whose time is not over. */
  list: () => readonly UsedUpAccount[];
  mark: (account: string, message: string) => void;
}

export const createUsedUpAccounts = (
  store?: UsedUpStore,
  now: () => number = Date.now,
): UsedUpAccounts => {
  let accounts = [...(store?.read() ?? [])];

  const list = (): UsedUpAccount[] => accounts.filter(({ until }) => until * 1000 > now());

  return {
    list,
    mark: (account, message) => {
      const until = Math.ceil(now() / 1000) + USED_UP_SECONDS;
      accounts = [
        ...list().filter((used) => used.account !== account),
        { account, message, until },
      ];
      try {
        store?.write(accounts);
      } catch {
        // Only a restart forgets it, and then Flow says it again.
      }
    },
  };
};
