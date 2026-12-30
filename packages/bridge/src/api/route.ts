import type { IncomingMessage, ServerResponse } from "node:http";

/** One request and where its answer goes. */
export interface Exchange {
  /** What the path of the route captured, else empty. */
  id: string;
  pathname: string;
  request: IncomingMessage;
  response: ServerResponse;
}

export interface Route<Args extends unknown[]> {
  handle: (exchange: Exchange, ...args: Args) => Promise<void> | void;
  method: "DELETE" | "GET" | "POST" | "PUT";
  path: RegExp | string;
}

const capture = (path: RegExp | string, pathname: string): string | undefined => {
  if (typeof path === "string") {
    return path === pathname ? "" : undefined;
  }
  return path.exec(pathname)?.[1];
};

/** The route for a request, ready to run. */
export const findRoute = <Args extends unknown[]>(
  routes: readonly Route<Args>[],
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
): ((...args: Args) => Promise<void> | void) | undefined => {
  for (const { handle, method, path } of routes) {
    const id = method === request.method ? capture(path, pathname) : undefined;
    if (id !== undefined) {
      return (...args) => handle({ id, pathname, request, response }, ...args);
    }
  }
  return undefined;
};
