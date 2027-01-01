import { describe, expect, it, vi } from "vitest";
import type { JobOrder, JobReport } from "@packages/protocol/jobs";
import { createUsedUpAccounts } from "../accounts/used-up-accounts";
import { startGeminiJob } from "../gemini/gemini-job";
import { createWarningLock } from "../warnings/warning-lock";
import { createChromeJobs, MAX_WAITING_API_JOBS, type JobDoor } from "./chrome-jobs";

const connect = () => {
  const warnings = createWarningLock();
  const chrome = createChromeJobs(() => [], warnings);
  const orders: JobOrder[] = [];
  const peer = chrome.onConnected((order) => {
    orders.push(order);
  });
  return { chrome, orders, peer, warnings };
};

const gemini = (door: JobDoor, prompt: string) => {
  const hooks = {
    onAnswer: vi.fn(),
    onFailed: vi.fn(),
    onOpened: vi.fn(),
    onStep: vi.fn(),
  };
  return { hooks, started: startGeminiJob(door, { chat: undefined, prompt }, hooks) };
};

const promptsOf = (orders: readonly JobOrder[]): string[] =>
  orders.flatMap((order) => (order.type === "chatStart" ? [order.prompt] : []));

const lastId = (orders: readonly JobOrder[]): string =>
  orders.findLast((order) => order.type === "chatStart")?.id ?? "";

const answer = (id: string): JobReport => ({
  id,
  isLast: true,
  text: "done",
  type: "chatAnswerPart",
});

const warn = (id: string): JobReport => ({
  id,
  isWarning: true,
  problem: "Limit reached",
  type: "chatFailed",
});

/** The next job starts after what the ended one does at once. */
const nextTurn = (): Promise<void> => Promise.resolve();

describe("the line", () => {
  it("lets the app wait for a request of a program, and go before the others", async () => {
    const { chrome, orders, peer } = connect();
    gemini(chrome.api, "api 1");
    gemini(chrome.api, "api 2");
    const app = gemini(chrome, "app");
    expect(app.started).toMatchObject({ ok: true, step: "inLine" });
    expect(promptsOf(orders)).toEqual(["api 1"]);
    peer.receive(answer(lastId(orders)));
    await nextTurn();
    expect(promptsOf(orders)).toEqual(["api 1", "app"]);
    expect(app.hooks.onStep).toHaveBeenCalledWith("opening");
    peer.receive(answer(lastId(orders)));
    await nextTurn();
    expect(promptsOf(orders)).toEqual(["api 1", "app", "api 2"]);
  });

  it("refuses a second job of the app, running or waiting", () => {
    const { chrome } = connect();
    gemini(chrome, "app");
    expect(gemini(chrome, "again").started).toMatchObject({ ok: false });
    const other = connect().chrome;
    gemini(other.api, "api");
    gemini(other, "app");
    expect(gemini(other, "again").started).toMatchObject({ ok: false });
  });

  it("lets what the app does next go before a waiting request", async () => {
    const { chrome, orders, peer } = connect();
    const first = gemini(chrome, "write");
    first.hooks.onAnswer.mockImplementation(() => {
      gemini(chrome, "check");
    });
    gemini(chrome.api, "api");
    peer.receive(answer(lastId(orders)));
    await nextTurn();
    expect(promptsOf(orders)).toEqual(["write", "check"]);
  });

  it("keeps a new request behind those that wait, also between two jobs", async () => {
    const { chrome, orders, peer } = connect();
    gemini(chrome, "app");
    gemini(chrome.api, "api 1");
    peer.receive(answer(lastId(orders)));
    expect(gemini(chrome.api, "api 2").started).toMatchObject({ step: "inLine" });
    await nextTurn();
    expect(promptsOf(orders)).toEqual(["app", "api 1"]);
  });

  it("refuses a request when too many wait", () => {
    const { chrome } = connect();
    gemini(chrome.api, "running");
    for (let index = 0; index < MAX_WAITING_API_JOBS; index += 1) {
      expect(gemini(chrome.api, "waiting").started).toMatchObject({ ok: true });
    }
    expect(gemini(chrome.api, "one too many").started).toMatchObject({ ok: false });
  });

  it("sends nothing for a waiting job that is stopped", async () => {
    const { chrome, orders, peer } = connect();
    gemini(chrome.api, "api");
    const { started } = gemini(chrome, "app");
    if (started.ok) {
      started.stop();
    }
    peer.receive(answer(lastId(orders)));
    await nextTurn();
    expect(orders.map(({ type }) => type)).toEqual(["chatStart"]);
  });

  it("refuses the waiting jobs when the connection is lost", () => {
    const { chrome, peer } = connect();
    const running = gemini(chrome.api, "api");
    const waiting = gemini(chrome, "app");
    peer.closed();
    expect(running.hooks.onFailed).toHaveBeenCalledOnce();
    expect(waiting.hooks.onFailed).toHaveBeenCalledExactlyOnceWith(
      "Connect the Chrome extension first.",
      false,
      "offline",
    );
  });
});

describe("a warning", () => {
  it("stops the site for everyone until a person unlocks it", async () => {
    const { chrome, orders, peer, warnings } = connect();
    const running = gemini(chrome.api, "api");
    const app = gemini(chrome, "app");
    const next = gemini(chrome.api, "api 2");
    running.hooks.onFailed.mockImplementation(() => {
      expect(warnings.read("gemini")).toBe("Limit reached");
    });
    peer.receive(warn(lastId(orders)));
    await nextTurn();
    expect(running.hooks.onFailed).toHaveBeenCalledExactlyOnceWith("Limit reached", true);
    for (const job of [app, next]) {
      expect(job.hooks.onFailed).toHaveBeenCalledExactlyOnceWith("Limit reached", true, "warning");
    }
    expect(promptsOf(orders)).toEqual(["api"]);
    expect(gemini(chrome.api, "later").started).toMatchObject({ ok: false });
    expect(gemini(chrome, "later").started).toMatchObject({ ok: false });
    warnings.lift("gemini");
    expect(gemini(chrome, "looked").started).toMatchObject({ ok: true });
  });

  it("leaves the jobs of the other site in line", async () => {
    const { chrome, orders, peer } = connect();
    gemini(chrome.api, "api");
    const onTurn = vi.fn();
    const onRefused = vi.fn();
    chrome.start({ onLost: vi.fn(), onReport: vi.fn() }, { onRefused, onTurn, site: "flow" });
    peer.receive(warn(lastId(orders)));
    await nextTurn();
    expect(onRefused).not.toHaveBeenCalled();
    expect(onTurn).toHaveBeenCalledOnce();
  });
});

describe("a late warning", () => {
  /** A job that already ended. The next one of its site runs, and one more waits. */
  const endedJob = async (how: "answered" | "stopped") => {
    const line = connect();
    const ended = gemini(line.chrome.api, "ended");
    const running = gemini(line.chrome.api, "running");
    const waiting = gemini(line.chrome.api, "waiting");
    const id = lastId(line.orders);
    if (how === "answered") {
      line.peer.receive(answer(id));
    } else if (ended.started.ok) {
      ended.started.stop();
    }
    await nextTurn();
    return { ...line, ended, id, running, waiting };
  };

  it.each(["stopped", "answered"] as const)("locks the site after its job was %s", async (how) => {
    const { chrome, id, peer, running, waiting, warnings } = await endedJob(how);
    peer.receive(warn(id));
    expect(warnings.read("gemini")).toBe("Limit reached");
    expect(warnings.read("flow")).toBeUndefined();
    expect(running.hooks.onFailed).not.toHaveBeenCalled();
    expect(waiting.hooks.onFailed).toHaveBeenCalledExactlyOnceWith(
      "Limit reached",
      true,
      "warning",
    );
    expect(gemini(chrome.api, "next").started).toMatchObject({ ok: false, reason: "warning" });
  });

  it("changes nothing when the late report is no warning", async () => {
    const { id, orders, peer, running, waiting, warnings } = await endedJob("stopped");
    peer.receive({ id, isWarning: false, problem: "No code block", type: "chatFailed" });
    peer.receive(answer(id));
    await nextTurn();
    expect(warnings.read("gemini")).toBeUndefined();
    for (const job of [running, waiting]) {
      expect(job.hooks.onFailed).not.toHaveBeenCalled();
      expect(job.hooks.onAnswer).not.toHaveBeenCalled();
    }
    expect(promptsOf(orders)).toEqual(["ended", "running"]);
  });

  it.each(["closed", "replaced"] as const)("is ignored from a %s connection", async (how) => {
    const { chrome, id, peer, warnings } = await endedJob("stopped");
    if (how === "closed") {
      peer.closed();
    }
    chrome.onConnected(vi.fn());
    peer.receive(warn(id));
    expect(warnings.read("gemini")).toBeUndefined();
  });
});

describe("a late usage limit", () => {
  it("is a warning, because no account of a job is known for it", () => {
    const warnings = createWarningLock();
    const usedUp = createUsedUpAccounts();
    const chrome = createChromeJobs(() => ["a@example.com"], warnings, undefined, usedUp);
    const peer = chrome.onConnected(vi.fn());
    const entry = { site: "flow" as const };
    const started = chrome.api.start({ onLost: vi.fn(), onReport: vi.fn() }, entry);
    if (!started.ok) {
      throw new Error(started.problem);
    }
    started.job.end();
    peer.receive({
      accountIssue: "usedUp",
      id: started.job.id,
      isWarning: true,
      problem: "Usage limit",
      type: "pictureFailed",
    });
    expect(warnings.read("flow")).toBe("Usage limit");
    expect(usedUp.list()).toEqual([]);
  });
});
