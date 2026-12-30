import type { JobProgress, Run } from "./run";

/** What the API is doing, for the host to show. */
export interface ApiActivity {
  /** The request that Gemini or Flow works on. */
  running: JobProgress | undefined;
  /** How many requests wait for their turn. */
  waiting: number;
}

interface Activity {
  changed: () => void;
  read: () => ApiActivity;
  /** Stops the request that runs now. */
  stop: () => void;
  stopAll: () => void;
  /** Stops every request of one app, also those that wait. */
  stopApp: (appId: string) => void;
  track: (run: Run, appId: string) => Run;
}

/** Follows every run until it has an outcome. */
export const createActivity = (onChange: () => void = () => undefined): Activity => {
  /** Every run without an outcome, with the app that asked for it. */
  const runs = new Map<Run, string>();
  const running = (): Run | undefined =>
    [...runs.keys()].find((run) => run.progress().step !== "inLine");

  const cancelWhere = (isMeant: (appId: string) => boolean): void => {
    // The last ones first, so that none that waits starts in between.
    for (const [run, appId] of [...runs].reverse()) {
      if (isMeant(appId)) {
        run.cancel();
      }
    }
  };

  return {
    changed: onChange,
    read: () => {
      const current = running();
      return { running: current?.progress(), waiting: runs.size - (current ? 1 : 0) };
    },
    stop: () => {
      running()?.cancel();
    },
    stopAll: () => {
      cancelWhere(() => true);
    },
    stopApp: (appId) => {
      cancelWhere((owner) => owner === appId);
    },
    track: (run, appId) => {
      runs.set(run, appId);
      void run.outcome.then(() => {
        runs.delete(run);
        onChange();
      });
      onChange();
      return run;
    },
  };
};
