import { ApiError } from "../api-error";
import type { Outcome, Run } from "../run";
import { now } from "../wire";

export const MAX_RESULTS = 10;

export interface RequestTimes {
  /** How long a result is kept. */
  keepMs: number;
  /** After this long without a question about it, a request that sent nothing is cancelled. */
  unpolledMs: number;
}

const TIMES: RequestTimes = { keepMs: 30 * 60 * 1000, unpolledMs: 2 * 60 * 1000 };

/** A request that the app named with its own id. */
export interface KeptRequest {
  /** Resolves at the next change, after `ms`, or when the signal aborts. */
  changed: (ms: number, signal: AbortSignal) => Promise<void>;
  /** In seconds. */
  createdAt: number;
  /** The app asks for the progress, so nobody has to wait on a connection. */
  detach: () => void;
  /** The result reached the app, so it is the first to make room. */
  fetched: () => void;
  /** For a caller that waits for the answer on its connection. */
  hold: () => { delivered: () => void; left: () => void };
  id: string;
  /** Undefined while the job waits or runs. */
  outcome: () => Outcome | undefined;
  /** The app asked about it, so it is still wanted. */
  polled: () => void;
  revision: () => number;
  run: Run;
}

export interface RequestKey {
  appId: string;
  /** What the request asks for. The same id cannot stand for two things. */
  fingerprint: string;
  id: string;
}

export interface RequestBook {
  find: (appId: string, id: string) => KeptRequest | undefined;
  /** The request with this id, else a new one. Throws when nothing started. */
  open: (key: RequestKey, start: (onProgress: () => void) => Run) => KeptRequest;
}

interface Entry {
  fingerprint: string;
  isFetched: boolean;
  request: KeptRequest;
  timer?: NodeJS.Timeout;
}

type Signal = Pick<KeptRequest, "changed" | "revision"> & { bump: () => void };

const createSignal = (): Signal => {
  let revision = 1;
  const listeners = new Set<() => void>();
  return {
    bump: () => {
      revision += 1;
      for (const listener of listeners) {
        listener();
      }
    },
    changed: (ms, signal) =>
      new Promise((resolve) => {
        const done = (): void => {
          clearTimeout(timer);
          listeners.delete(done);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        listeners.add(done);
        signal.addEventListener("abort", done);
      }),
    revision: () => revision,
  };
};

/** Kept in memory only: after a restart an id is unknown, and nothing is sent again by itself. */
export const createRequestBook = ({ keepMs, unpolledMs }: RequestTimes = TIMES): RequestBook => {
  const entries = new Map<string, Entry>();
  /** The results, oldest first, with their keys. */
  const finished = new Map<Entry, string>();

  const drop = (entry: Entry): void => {
    const key = finished.get(entry);
    finished.delete(entry);
    if (key !== undefined && entries.get(key) === entry) {
      entries.delete(key);
    }
    clearTimeout(entry.timer);
  };

  const finish = (key: string, entry: Entry): void => {
    clearTimeout(entry.timer);
    finished.set(entry, key);
    entry.timer = setTimeout(() => {
      drop(entry);
    }, keepMs).unref();
    if (finished.size > MAX_RESULTS) {
      const all = [...finished.keys()];
      const [oldest = entry] = all;
      drop(all.find(({ isFetched }) => isFetched) ?? oldest);
    }
  };

  const create = (
    key: string,
    { fingerprint, id }: RequestKey,
    start: (onProgress: () => void) => Run,
  ): Entry => {
    const { bump, changed, revision } = createSignal();
    const run = start(bump);
    let outcome: Outcome | undefined;
    let holders = 0;
    let isDetached = false;

    const expireLater = (): void => {
      if (outcome) {
        return;
      }
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        if (holders > 0) {
          expireLater();
        } else if (!run.isSent()) {
          run.cancel();
        }
      }, unpolledMs).unref();
    };

    /** The caller left before the answer. */
    const left = (): void => {
      holders -= 1;
      if (holders > 0 || isDetached || outcome || run.isSent()) {
        expireLater();
        return;
      }
      // Nothing was sent and nobody else waits, so the same id can ask anew.
      if (entries.get(key) === entry) {
        entries.delete(key);
      }
      run.cancel();
    };

    const entry: Entry = {
      fingerprint,
      isFetched: false,
      request: {
        changed,
        createdAt: now(),
        detach: () => {
          isDetached = true;
        },
        fetched: () => {
          entry.isFetched = true;
        },
        hold: () => {
          holders += 1;
          return {
            delivered: () => {
              holders -= 1;
              entry.isFetched = true;
            },
            left,
          };
        },
        id,
        outcome: () => outcome,
        polled: expireLater,
        revision,
        run,
      },
    };
    void run.outcome.then((result) => {
      outcome = result;
      // A request that was dropped because its caller left is not a result to keep.
      if (entries.get(key) === entry) {
        finish(key, entry);
      }
      bump();
    });
    expireLater();
    return entry;
  };

  /** A failure that may be repeated sent nothing, so the same id can try again. */
  const canStartAnew = ({ request }: Entry): boolean => {
    const outcome = request.outcome();
    return outcome !== undefined && !outcome.ok && outcome.error.isRepeatable;
  };

  return {
    find: (appId, id) => entries.get(`${appId}\n${id}`)?.request,
    open: (wanted, start) => {
      const key = `${wanted.appId}\n${wanted.id}`;
      const known = entries.get(key);
      if (known && known.fingerprint !== wanted.fingerprint) {
        throw new ApiError("request_id_used", "This request id was used for another request.");
      }
      if (known && !canStartAnew(known)) {
        return known.request;
      }
      if (known) {
        drop(known);
      }
      const entry = create(key, wanted, start);
      entries.set(key, entry);
      return entry.request;
    },
  };
};
