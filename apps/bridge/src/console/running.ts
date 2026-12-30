import type { ControlView } from "@packages/control-api/view";
import type { ControlClient } from "./control-client";

const POLL_MS = 200;
const POLLS = 75;

export interface RunningOptions {
  client: ControlClient;
  /** Starts the program on its own, without a window. */
  launchServe: () => Promise<{ hasExited: () => boolean }>;
  sleep: (ms: number) => Promise<void>;
}

/** The view of the running program, starting it first if needed. */
export const ensureRunning = async ({
  client,
  launchServe,
  sleep,
}: RunningOptions): Promise<{ isStarted: boolean; view: ControlView }> => {
  const running = await client.read();
  if (running) {
    return { isStarted: false, view: running };
  }
  const child = await launchServe();
  for (let poll = 0; poll < POLLS && !child.hasExited(); poll += 1) {
    await sleep(POLL_MS);
    // While it starts, it can listen before it saved its token.
    const view = await client.read().catch(() => undefined);
    if (view) {
      return { isStarted: true, view };
    }
  }
  throw new Error('tabgate did not start. Run "tabgate serve" in a terminal to see why.');
};

/** Asks the program to end and waits until it is gone. False when it did not run. */
export const stopRunning = async ({
  client,
  sleep,
}: Pick<RunningOptions, "client" | "sleep">): Promise<boolean> => {
  if (!(await client.read())) {
    return false;
  }
  await client.send("POST", "/control/shutdown");
  for (let poll = 0; poll < POLLS; poll += 1) {
    await sleep(POLL_MS);
    if (!(await client.read().catch(() => undefined))) {
      return true;
    }
  }
  throw new Error("tabgate did not stop.");
};
