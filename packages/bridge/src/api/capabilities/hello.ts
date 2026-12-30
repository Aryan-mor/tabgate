import { sendJson } from "../http";
import type { Route } from "../route";
import type { HostFacts } from "./host-facts";

export const API_VERSION = 1;
/** Only what this server can really do. */
export const CAPABILITIES = [
  "accounts",
  "async_requests",
  "cancel",
  "chat_target",
  "connect",
  "projects",
  "requests",
  "warnings",
] as const;

/** `GET /tabgate/v1/hello`, for anyone on this computer. It holds nothing secret. */
export const helloRoutes = (hostName: string, host: HostFacts): Route<[]>[] => [
  {
    handle: ({ response }) => {
      sendJson(response, 200, {
        apiVersion: API_VERSION,
        capabilities: CAPABILITIES,
        chrome: host.chromeState(),
        name: hostName,
        object: "tabgate.hello",
        version: host.version,
      });
    },
    method: "GET",
    path: "/tabgate/v1/hello",
  },
];
