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
import type { VideoOptions } from "../videos/ask-flow-video";
import { VIDEO_MODEL } from "../videos/video-request";
import { listCapabilities } from "./hello";
import type { HostFacts } from "./host-facts";

const listWarnings = (warnings: HostFacts["warnings"]): object[] =>
  SITES.flatMap((site) => {
    const warning = warnings?.find(site);
    return warning ? [{ ...warning, site }] : [];
  });

/** The body of `GET /tabgate/v1/status`. */
export const toStatus = (
  { appId, name, permissions }: Caller,
  host: HostFacts,
  { running, waiting }: ApiActivity,
  videos?: VideoOptions,
): object => ({
  accounts: host.readAccounts(),
  usedUpAccounts: host.readUsedUp?.() ?? [],
  app: { id: appId, name, permissions },
  capabilities: listCapabilities(videos !== undefined),
  chrome: host.chromeState(),
  limits: {
    chatPrompt: MAX_CHAT_PROMPT_LENGTH,
    fileBytes: MAX_FILE_BYTES,
    prompt: MAX_PROMPT_LENGTH,
    references: MAX_REFERENCES,
  },
  line: { running: running ? 1 : 0, waiting },
  models: { chat: CHAT_MODEL, picture: IMAGE_MODEL, ...(videos && { video: VIDEO_MODEL }) },
  object: "tabgate.status",
  ...(videos && { videos: { maxPerRun: videos.budget.limit(), used: videos.budget.used() } }),
  warnings: listWarnings(host.warnings),
});

/** `GET /tabgate/v1/status` */
export const statusRoutes = (
  host: HostFacts,
  activity: () => ApiActivity,
  videos?: VideoOptions,
): Route<[Caller]>[] => [
  {
    handle: ({ response }, caller) => {
      sendJson(response, 200, toStatus(caller, host, activity(), videos));
    },
    method: "GET",
    path: "/tabgate/v1/status",
  },
];
