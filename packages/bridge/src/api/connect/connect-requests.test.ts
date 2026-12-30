import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../api-error";
import {
  challengeOf,
  CONNECT_FAILURE_WINDOW_MS,
  CONNECT_TTL_MS,
  createConnectRequests,
  type ConnectRequests,
} from "./connect-requests";

const VERIFIER = "v".repeat(64);
const asked = {
  challenge: challengeOf(VERIFIER),
  name: "Test app",
  permissions: [],
};

let time: number;
let requests: ConnectRequests;

const codeOf = (action: () => unknown): string | undefined => {
  try {
    action();
    return undefined;
  } catch (error) {
    return error instanceof ApiError ? error.code : "other";
  }
};

const redeem = (id: string, verifier = VERIFIER) =>
  requests.redeem(id, verifier, (approval) => approval);

const denyOne = (): void => {
  requests.deny(requests.ask(asked).code);
};

beforeEach(() => {
  time = 1_000_000;
  requests = createConnectRequests(() => time);
});

describe("connect requests", () => {
  it("waits for the person and hands out the approval once", () => {
    const { code, expiresAt, id } = requests.ask(asked);
    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    expect(expiresAt).toBe((time + CONNECT_TTL_MS) / 1000);
    expect(requests.pending()).toMatchObject({ code, name: "Test app" });
    expect(redeem(id)).toBeUndefined();
    expect(requests.allow(code.toLowerCase())).toBe(true);
    expect(requests.pending()).toBeUndefined();
    expect(redeem(id)).toEqual({ name: "Test app", permissions: [] });
    expect(codeOf(() => redeem(id))).toBe("connect_expired");
  });

  it("keeps the approval when the key cannot be made", () => {
    const { code, id } = requests.ask(asked);
    requests.allow(code);
    const fail = (): never => {
      throw new Error("disk full");
    };
    expect(() => {
      requests.redeem(id, VERIFIER, fail);
    }).toThrow("disk full");
    expect(redeem(id)).toBeDefined();
  });

  it("refuses a wrong verifier and an unknown id", () => {
    const { code, id } = requests.ask(asked);
    requests.allow(code);
    expect(codeOf(() => redeem(id, "wrong"))).toBe("forbidden");
    expect(codeOf(() => redeem("unknown"))).toBe("not_found");
    expect(redeem(id)).toBeDefined();
  });

  it("has one open request at a time", () => {
    const { code, id } = requests.ask(asked);
    expect(codeOf(() => requests.ask(asked))).toBe("connect_busy");
    requests.allow(code);
    expect(codeOf(() => requests.ask(asked))).toBe("connect_busy");
    redeem(id);
    expect(codeOf(() => requests.ask(asked))).toBeUndefined();
  });

  it("runs out after two minutes", () => {
    const { code, id } = requests.ask(asked);
    time += CONNECT_TTL_MS;
    expect(requests.allow(code)).toBe(false);
    expect(codeOf(() => redeem(id))).toBe("connect_expired");
    const next = requests.ask(asked);
    requests.allow(next.code);
    time += CONNECT_TTL_MS;
    expect(codeOf(() => redeem(next.id))).toBe("connect_expired");
  });

  it("says when the person denied", () => {
    const { code, id } = requests.ask(asked);
    expect(requests.deny("----")).toBe(false);
    expect(requests.deny(code)).toBe(true);
    expect(requests.allow(code)).toBe(false);
    expect(codeOf(() => redeem(id))).toBe("connect_denied");
  });

  it("refuses new ones after three failures until the person opens the program", () => {
    denyOne();
    requests.ask(asked);
    time += CONNECT_TTL_MS;
    denyOne();
    expect(codeOf(() => requests.ask(asked))).toBe("connect_busy");
    time += CONNECT_FAILURE_WINDOW_MS;
    expect(codeOf(() => requests.ask(asked))).toBe("connect_busy");
    requests.reset();
    expect(codeOf(() => requests.ask(asked))).toBeUndefined();
  });

  it("does not count failures that are further apart than ten minutes", () => {
    for (let count = 0; count < 4; count += 1) {
      denyOne();
      time += CONNECT_FAILURE_WINDOW_MS / 2;
    }
    expect(codeOf(() => requests.ask(asked))).toBeUndefined();
  });
});
