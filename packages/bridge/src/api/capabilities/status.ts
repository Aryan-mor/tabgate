import {
  MAX_CHAT_PROMPT_LENGTH,
  MAX_FILE_BYTES,
  MAX_PROMPT_LENGTH,
  MAX_REFERENCES,
} from "@packages/protocol/limits";
import { SITES } from "../../warnings/warning-lock";
import type { ApiActivity } from "../activity";
import type { Caller } from "../apps/app-book";
import { CHAT_MODEL } from "../chat/request-parts";
import { sendJson } from "../http";
import { IMAGE_MODEL } from "../pictures/picture-request";
import type { Route } from "../route";
import { CAPABILITIES } from "./hello";
import type { HostFacts } from "./host-facts";

const listWarnings = (warnings: HostFacts["warnings"]): object[] =>
  SITES.flatMap((site) => {
    const message = warnings?.read(site);
    return message === undefined ? [] : [{ message, site }];
  });

/** The body of `GET /tabgate/v1/status`. */
export const toStatus = (
  { appId, name, permissions }: Caller,
  host: HostFacts,
  { running, waiting }: ApiActivity,
): object => ({
  accounts: host.readAccounts(),
  app: { id: appId, name, permissions },
  capabilities: CAPABILITIES,
  chrome: host.chromeState(),
  limits: {
    chatPrompt: MAX_CHAT_PROMPT_LENGTH,
    fileBytes: MAX_FILE_BYTES,
    prompt: MAX_PROMPT_LENGTH,
    references: MAX_REFERENCES,
  },
  line: { running: running ? 1 : 0, waiting },
  models: { chat: CHAT_MODEL, picture: IMAGE_MODEL },
  object: "tabgate.status",
  warnings: listWarnings(host.warnings),
});

/** `GET /tabgate/v1/status` */
export const statusRoutes = (host: HostFacts, activity: () => ApiActivity): Route<[Caller]>[] => [
  {
    handle: ({ response }, caller) => {
      sendJson(response, 200, toStatus(caller, host, activity()));
    },
    method: "GET",
    path: "/tabgate/v1/status",
  },
];
