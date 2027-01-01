import { randomUUID } from "node:crypto";
import type { JobOrder, JobReport } from "@packages/protocol/jobs";
import type { OnConnected } from "@packages/protocol/peer";
import { chooseAccounts, type AccountsWanted, type ChosenAccounts } from "../accounts/job-accounts";
import { createUsedUpAccounts } from "../accounts/used-up-accounts";
import type { Problem } from "../problem";
import { SITE_NAMES, type Site, type WarningLock } from "../warnings/warning-lock";

/** How many jobs of other programs can wait for their turn. */
export const MAX_WAITING_API_JOBS = 20;

const NOT_CONNECTED = "Connect the Chrome extension first.";

/** Why a job cannot run. Nothing was sent. */
export type RefusalReason = "account" | "busy" | "lineFull" | "offline" | "usedUp" | "warning";

export interface Refusal extends Problem {
  reason: RefusalReason;
}

interface JobHooks {
  /** The connection is gone, so nothing more comes. */
  onLost: () => void;
  onReport: (report: JobReport) => void;
}

/** What a job tells the line about itself. A warning of its site stops it. */
export interface JobEntry extends AccountsWanted {
  /** The job waited and never started, so nothing was sent. */
  onRefused?: (problem: string, reason: RefusalReason) => void;
  /** The job waited, and now it is its turn. */
  onTurn?: (job: ChromeJob) => void;
}

export interface ChromeJob {
  /** The one account that it runs with, once it is its turn. Only a job in Flow has one. */
  account?: string | undefined;
  /** Lets the next job start. A job that still waits leaves the line. */
  end: () => void;
  id: string;
  /** Does nothing while the job waits. */
  send: (order: JobOrder) => void;
}

export interface JobDoor {
  start: (
    hooks: JobHooks,
    entry?: JobEntry,
  ) => Refusal | { isWaiting: boolean; job: ChromeJob; ok: true };
}

/** `start` is for the app itself. */
export interface ChromeJobs extends JobDoor {
  /** For the requests of other programs, which wait behind the app. */
  api: JobDoor;
  onConnected: OnConnected<JobReport, JobOrder>;
}

type Owner = "api" | "app";
type Send = (order: JobOrder) => void;

interface LineJob {
  entry: JobEntry;
  hooks: JobHooks;
  id: string;
  owner: Owner;
}

interface RunningJob extends LineJob, ChosenAccounts {
  send: Send;
}

/** Every order that starts a job says which Google accounts it may use. */
const withAccounts = (order: JobOrder, accounts: readonly string[]): JobOrder =>
  (order.type === "pictureStart" || order.type === "videoStart" || order.type === "chatStart") &&
  accounts.length > 0
    ? { ...order, accounts: [...accounts] }
    : order;

const warningOf = (report: JobReport): { problem: string; site: Site } | undefined => {
  const isFailure =
    report.type === "pictureFailed" ||
    report.type === "videoFailed" ||
    report.type === "chatFailed";
  if (!isFailure || !report.isWarning) {
    return undefined;
  }
  return { problem: report.problem, site: report.type === "chatFailed" ? "gemini" : "flow" };
};

/**
 * Everything the extension does goes through here, one job at a time over the one connection. The
 * app's job waits only for a job of another program, and goes before those that wait.
 */
export const createChromeJobs = (
  readAccounts: () => readonly string[] = () => [],
  warnings?: WarningLock,
  howToLift: (site: Site) => string = () => "lift the warning in the program",
  usedUp = createUsedUpAccounts(),
): ChromeJobs => {
  let connected: Send | undefined;
  let running: RunningJob | undefined;
  let waiting: LineJob[] = [];

  const refused = (reason: RefusalReason, problem: string): Refusal => ({
    ok: false,
    problem,
    reason,
  });
  const offline = (): Refusal => refused("offline", NOT_CONNECTED);

  const choose = (entry: JobEntry) => chooseAccounts(readAccounts(), usedUp, entry);

  /** Why a job can neither start nor wait, or else the accounts that it would start with. */
  const admit = (owner: Owner, entry: JobEntry): Refusal | (ChosenAccounts & { ok: true }) => {
    const { site } = entry;
    if (site && warnings?.read(site) !== undefined) {
      const name = SITE_NAMES[site];
      return refused(
        "warning",
        `${name} showed a warning. Look at it in ${name} first, then ${howToLift(site)}.`,
      );
    }
    const isAppBusy = running?.owner === "app" || waiting.some((job) => job.owner === "app");
    if (owner === "app" && isAppBusy) {
      return refused("busy", "Another job is already running in Chrome. Wait, or stop it.");
    }
    if (!connected) {
      return offline();
    }
    const choice = choose(entry);
    if (!choice.ok) {
      return refused(choice.reason, choice.problem);
    }
    const waitingRequests = waiting.filter((job) => job.owner === "api").length;
    return owner === "api" && waitingRequests >= MAX_WAITING_API_JOBS
      ? refused("lineFull", "Too many requests are waiting already.")
      : choice;
  };

  const drop = (
    isDropped: (job: LineJob) => boolean,
    problem: string,
    reason: RefusalReason,
  ): void => {
    const dropped = waiting.filter(isDropped);
    waiting = waiting.filter((job) => !isDropped(job));
    for (const job of dropped) {
      job.entry.onRefused?.(problem, reason);
    }
  };

  const lockSite = ({ problem, site }: { problem: string; site: Site }): void => {
    warnings?.lock(site, problem);
    drop((job) => job.entry.site === site, problem, "warning");
  };

  /** A usage limit that charged nothing uses up the account of its job and locks nothing. */
  const takeUsageLimit = (report: JobReport): JobReport => {
    if (!("accountIssue" in report) || report.accountIssue !== "usedUp") {
      return report;
    }
    const account = running?.id === report.id ? running.account : undefined;
    // Without a known account it stays the warning that it is.
    if (account === undefined) {
      return { ...report, accountIssue: undefined };
    }
    usedUp.mark(account, report.problem);
    return { ...report, isWarning: false };
  };

  const handleOf = (id: string, account?: string): ChromeJob => ({
    account,
    end: () => {
      waiting = waiting.filter((job) => job.id !== id);
      if (running?.id === id) {
        running = undefined;
        // Not at once: what the job that ended does next, like a check of its answer, goes first.
        queueMicrotask(advance);
      }
    },
    id,
    send: (order) => {
      if (running?.id === id) {
        running.send(withAccounts(order, running.accounts));
      }
    },
  });

  const advance = (): void => {
    if (running || !connected) {
      return;
    }
    const next = waiting.shift();
    if (!next) {
      return;
    }
    // The list, and which accounts are used up, can have changed while the job waited.
    const choice = choose(next.entry);
    if (!choice.ok) {
      next.entry.onRefused?.(choice.problem, choice.reason);
      advance();
      return;
    }
    running = { ...next, ...choice, send: connected };
    next.entry.onTurn?.(handleOf(next.id, choice.account));
  };

  const startAs =
    (owner: Owner): JobDoor["start"] =>
    (hooks, entry = {}) => {
      const admitted = admit(owner, entry);
      if (!admitted.ok) {
        return admitted;
      }
      if (!connected) {
        return offline();
      }
      const job = { entry, hooks, id: randomUUID(), owner };
      // Between two jobs, requests that already wait still go before a new one.
      const isWaiting = running !== undefined || (owner === "api" && waiting.length > 0);
      if (!isWaiting) {
        running = { ...job, ...admitted, send: connected };
      } else if (owner === "app") {
        waiting.unshift(job);
      } else {
        waiting.push(job);
      }
      const account = isWaiting ? undefined : admitted.account;
      return { isWaiting, job: handleOf(job.id, account), ok: true };
    };

  return {
    api: { start: startAs("api") },
    onConnected: (send) => {
      connected = send;
      return {
        closed: () => {
          if (connected === send) {
            connected = undefined;
            drop(() => true, NOT_CONNECTED, "offline");
          }
          if (running?.send === send) {
            running.hooks.onLost();
          }
        },
        receive: (received) => {
          const report = takeUsageLimit(received);
          const warning = warningOf(report);
          // A warning counts after its job ended too, but not from a connection that is replaced.
          if (warning && (running?.id === report.id || connected === send)) {
            lockSite(warning);
          }
          if (running?.id === report.id) {
            running.hooks.onReport(report);
          }
        },
      };
    },
    start: startAs("app"),
  };
};
