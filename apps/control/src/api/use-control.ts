import { useCallback, useEffect, useState } from "react";
import type { ControlView } from "@packages/control-api/view";
import { SessionEndedError, type ControlApi } from "./control-api";

const POLL_MS = 1500;

export interface Control {
  api: ControlApi;
  /** The last failure, until the next click. */
  problem: string | undefined;
  /** Does what a click asks for, then reads the state again. */
  run: (action: () => Promise<unknown>) => void;
  view: ControlView;
}

export type ControlState =
  { control: Control; state: "ready" } | { state: "ended" } | { state: "loading" };

/** The state of the program, read again every moment. */
export const useControl = (api: ControlApi): ControlState => {
  const [view, setView] = useState<ControlView>();
  const [problem, setProblem] = useState<string>();
  const [isEnded, setIsEnded] = useState(false);

  const fail = useCallback((error: unknown): void => {
    if (error instanceof SessionEndedError) {
      setIsEnded(true);
    } else {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const read = useCallback(async (): Promise<void> => {
    try {
      setView(await api.readView());
    } catch (error) {
      fail(error);
    }
  }, [api, fail]);

  useEffect(() => {
    const timer = setInterval(() => void read(), POLL_MS);
    const first = setTimeout(() => void read(), 0);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [read]);

  const run = useCallback(
    (action: () => Promise<unknown>): void => {
      setProblem(undefined);
      void action().then(read, fail);
    },
    [fail, read],
  );

  if (isEnded) {
    return { state: "ended" };
  }
  return view ? { control: { api, problem, run, view }, state: "ready" } : { state: "loading" };
};
