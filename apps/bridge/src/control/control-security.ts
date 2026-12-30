import type { IncomingMessage, ServerResponse } from "node:http";
import { ApiError } from "@packages/bridge/api/api-error";
import { isAuthorized } from "@packages/bridge/token";
import { APP_HOST } from "@packages/protocol/address";
import type { Sessions } from "./session";

/** Who controls the program: a command of this user, or a page that had a ticket. */
export type Controller = "cli" | "page";

const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};
const OWN_SITES: ReadonlySet<string> = new Set(["none", "same-origin"]);

export const setSecurityHeaders = (response: ServerResponse): void => {
  for (const [name, value] of Object.entries(HEADERS)) {
    response.setHeader(name, value);
  }
};

const ownOrigin = (port: number): string => `http://${APP_HOST}:${port}`;

const forbidden = (): ApiError =>
  new ApiError("forbidden", "Only the control page itself can use this.");

/** Keeps every other website out, also one on another port of this computer. */
export const checkSource = (request: IncomingMessage, port: number): void => {
  const { host, origin } = request.headers;
  const site = request.headers["sec-fetch-site"];
  const isOwnSite = site === undefined || OWN_SITES.has(site);
  const isOwnOrigin = origin === undefined || origin === ownOrigin(port);
  if (host !== `${APP_HOST}:${port}` || !isOwnOrigin || !isOwnSite) {
    throw forbidden();
  }
};

/** A page proves a change with its origin. A command has none, and a browser always sends one. */
export const requireOwnPage = (request: IncomingMessage, port: number): void => {
  if (request.headers.origin !== ownOrigin(port)) {
    throw forbidden();
  }
};

export const checkController = (
  request: IncomingMessage,
  port: number,
  sessions: Sessions,
  cliToken: string,
): Controller => {
  const { authorization, origin } = request.headers;
  if (sessions.isSession(authorization)) {
    if (request.method !== "GET") {
      requireOwnPage(request, port);
    }
    return "page";
  }
  if (origin === undefined && isAuthorized(authorization, cliToken)) {
    return "cli";
  }
  throw new ApiError("invalid_api_key", "Open the control page again with `tabgate open`.");
};
