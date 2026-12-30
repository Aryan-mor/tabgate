import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOutcome, type Run } from "../run";
import { createRequestBook, MAX_RESULTS, type RequestBook } from "./request-book";

let book: RequestBook;

const open = (id: string): { succeed: () => Promise<void> } => {
  const { outcome, succeed } = createOutcome();
  const run: Run = {
    cancel: vi.fn(),
    isSent: () => true,
    opened: () => null,
    outcome,
    progress: () => ({ kind: "picture", step: "making" }),
  };
  book.open({ appId: "app", fingerprint: id, id }, () => run);
  return {
    succeed: async () => {
      succeed(() => ({ body: {}, events: [] }));
      await outcome;
    },
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  book = createRequestBook({ keepMs: 1000, unpolledMs: 100 });
});

afterEach(() => vi.useRealTimers());

describe("the request book", () => {
  it("forgets a result after its time", async () => {
    await open("one").succeed();
    expect(book.find("app", "one")).toBeDefined();
    vi.advanceTimersByTime(1000);
    expect(book.find("app", "one")).toBeUndefined();
  });

  it("keeps ten results, and lets fetched ones go first", async () => {
    for (let index = 0; index < MAX_RESULTS; index += 1) {
      await open(`r${index}`).succeed();
    }
    book.find("app", "r3")?.fetched();
    await open("new").succeed();
    expect(book.find("app", "r3")).toBeUndefined();
    expect(book.find("app", "r0")).toBeDefined();
    await open("newer").succeed();
    expect(book.find("app", "r0")).toBeUndefined();
  });

  it("keeps a request that still runs", () => {
    open("running");
    vi.advanceTimersByTime(10_000);
    expect(book.find("app", "running")).toBeDefined();
  });
});
