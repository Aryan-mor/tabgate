import { errorAnswerSchema } from "@packages/control-api/requests";
import { viewSchema, type ControlView } from "@packages/control-api/view";
import { APP_HOST } from "@packages/protocol/address";

type Method = "DELETE" | "GET" | "POST" | "PUT";

/** How a command reaches the tabgate that runs. */
export interface ControlClient {
  /** Undefined when tabgate does not run. */
  read: () => Promise<ControlView | undefined>;
  send: (method: Method, path: string, body?: unknown) => Promise<unknown>;
}

interface ControlClientOptions {
  port: number;
  /** The token that the running tabgate saved. */
  readToken: () => Promise<string | undefined>;
}

export const NOT_RUNNING = "tabgate is not running. Start it with `tabgate start`.";

/** True when nothing listens. */
const isRefused = (error: unknown): boolean =>
  error instanceof Error &&
  error.cause instanceof Error &&
  "code" in error.cause &&
  (error.cause.code === "ECONNREFUSED" || error.cause.code === "ECONNRESET");

const toFailure = async (response: Response, port: number): Promise<Error> => {
  if (response.status === 401) {
    return new Error(`Port ${port} is answered by something that is not your tabgate.`);
  }
  const body = errorAnswerSchema.safeParse(await response.json().catch(() => undefined));
  return new Error(body.success ? body.data.error.message : `tabgate answered ${response.status}.`);
};

export const createControlClient = ({ port, readToken }: ControlClientOptions): ControlClient => {
  const call = async (method: Method, path: string, body?: unknown): Promise<unknown> => {
    const token = await readToken();
    if (!token) {
      return undefined;
    }
    try {
      const response = await fetch(`http://${APP_HOST}:${port}${path}`, {
        headers: { authorization: `Bearer ${token}` },
        method,
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        throw await toFailure(response, port);
      }
      return await response.json();
    } catch (error) {
      if (isRefused(error)) {
        return undefined;
      }
      throw error;
    }
  };

  return {
    read: async () => {
      const view = await call("GET", "/control/state");
      return view === undefined ? undefined : viewSchema.parse(view);
    },
    send: async (method, path, body) => {
      const answer = await call(method, path, body);
      if (answer === undefined) {
        throw new Error(NOT_RUNNING);
      }
      return answer;
    },
  };
};
