import { createHash, randomInt, randomUUID } from "node:crypto";
import { ApiError } from "../api-error";
import type { Permission } from "../apps/app-book";
import { isSameKey } from "../apps/app-key";

export const CONNECT_TTL_MS = 2 * 60 * 1000;
export const MAX_CONNECT_FAILURES = 3;
export const CONNECT_FAILURE_WINDOW_MS = 10 * 60 * 1000;

/** No characters that look alike. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 4;
/** Old requests are kept for a while, so that their apps learn how they ended. */
const KEPT_REQUESTS = 10;

export interface ConnectAsk {
  /** SHA-256, as hex, of the verifier that only the asking app knows. */
  challenge: string;
  name: string;
  permissions: readonly Permission[];
}

export interface OpenedRequest {
  code: string;
  /** In seconds. */
  expiresAt: number;
  id: string;
}

/** What the person is asked to allow. */
export interface PendingRequest extends OpenedRequest {
  name: string;
  permissions: readonly Permission[];
}

export interface Approval {
  name: string;
  permissions: readonly Permission[];
}

export interface ConnectRequests {
  /** For a person only. */
  allow: (code: string) => boolean;
  ask: (asked: ConnectAsk) => OpenedRequest;
  deny: (code: string) => boolean;
  pending: () => PendingRequest | undefined;
  /** Calls `issue` once, after the person allowed. Undefined while the person has not answered. */
  redeem: <Result>(
    id: string,
    verifier: string,
    issue: (approval: Approval) => Result,
  ) => Result | undefined;
  /** For when the person opens the control page: requests are taken again. */
  reset: () => void;
}

interface Entry extends ConnectAsk {
  code: string;
  expiresAt: number;
  id: string;
  state: "allowed" | "denied" | "expired" | "redeemed" | "waiting";
}

const createCode = (): string =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(
    "",
  );

export const challengeOf = (verifier: string): string =>
  createHash("sha256").update(verifier).digest("hex");

const toPending = ({ code, expiresAt, id, name, permissions }: Entry): PendingRequest => ({
  code,
  expiresAt: Math.floor(expiresAt / 1000),
  id,
  name,
  permissions,
});

/**
 * Requests of apps that want a key. One is open at a time, and only a person answers it. The host
 * is told of each new one through `onAsk`, so that it can show it.
 */
export const createConnectRequests = (
  clock: () => number = Date.now,
  onAsk: (request: PendingRequest) => void = () => undefined,
): ConnectRequests => {
  let entries: Entry[] = [];
  let failures: number[] = [];
  let isBlocked = false;

  const countFailure = (at: number): void => {
    failures = [...failures.filter((earlier) => at - earlier < CONNECT_FAILURE_WINDOW_MS), at];
    isBlocked ||= failures.length >= MAX_CONNECT_FAILURES;
  };

  /** Ends what ran out. Called before everything that reads the state. */
  const expire = (): void => {
    for (const entry of entries) {
      const isOver = clock() >= entry.expiresAt;
      if (isOver && entry.state === "waiting") {
        entry.state = "expired";
        countFailure(entry.expiresAt);
      } else if (isOver && entry.state === "allowed") {
        entry.state = "expired";
      }
    }
  };

  const open = (): Entry | undefined => {
    expire();
    return entries.find(({ state }) => state === "waiting" || state === "allowed");
  };

  const waiting = (code: string): Entry | undefined => {
    const entry = open();
    return entry?.state === "waiting" && entry.code === code.toUpperCase() ? entry : undefined;
  };

  const checked = (id: string, verifier: string): Entry => {
    expire();
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) {
      throw new ApiError("not_found", "There is no such connection request.");
    }
    if (!isSameKey(challengeOf(verifier), entry.challenge)) {
      throw new ApiError("forbidden", "The verifier does not fit this request.");
    }
    return entry;
  };

  return {
    allow: (code) => {
      const entry = waiting(code);
      if (!entry) {
        return false;
      }
      entry.state = "allowed";
      return true;
    },
    ask: (asked) => {
      const current = open();
      if (isBlocked) {
        const problem = "Too many connection requests failed. Open the program to allow new ones.";
        throw new ApiError("connect_busy", problem);
      }
      if (current) {
        throw new ApiError("connect_busy", "Another connection request is open.");
      }
      const entry: Entry = {
        ...asked,
        code: createCode(),
        expiresAt: clock() + CONNECT_TTL_MS,
        id: randomUUID(),
        state: "waiting",
      };
      entries = [...entries, entry].slice(-KEPT_REQUESTS);
      const pending = toPending(entry);
      onAsk(pending);
      const { code, expiresAt, id } = pending;
      return { code, expiresAt, id };
    },
    deny: (code) => {
      const entry = waiting(code);
      if (!entry) {
        return false;
      }
      entry.state = "denied";
      countFailure(clock());
      return true;
    },
    pending: () => {
      const entry = open();
      return entry?.state === "waiting" ? toPending(entry) : undefined;
    },
    redeem: (id, verifier, issue) => {
      const entry = checked(id, verifier);
      if (entry.state === "waiting") {
        return undefined;
      }
      if (entry.state === "denied") {
        throw new ApiError("connect_denied", "The person did not allow the connection.");
      }
      if (entry.state !== "allowed") {
        throw new ApiError("connect_expired", "The connection request ran out or was used.");
      }
      const result = issue({ name: entry.name, permissions: entry.permissions });
      entry.state = "redeemed";
      return result;
    },
    reset: () => {
      failures = [];
      isBlocked = false;
    },
  };
};
