import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { ApiError } from "@packages/bridge/api/api-error";
import { parseBody, parseValue, readBody } from "@packages/bridge/api/http";
import type { Route } from "@packages/bridge/api/route";
import { SITES, type Site } from "@packages/bridge/warnings/warning-lock";
import {
  accountsRequestSchema,
  allowRequestSchema,
  autostartRequestSchema,
  denyRequestSchema,
  unlockRequestSchema,
  updateSettingsSchema,
  videoLimitRequestSchema,
} from "@packages/control-api/requests";
import { accountsSchema } from "@packages/protocol/accounts";
import type { Controller } from "./control-security";
import { toView, type Controlled } from "./control-view";

export const MAX_CONTROL_BODY_BYTES = 16 * 1024;

export const sendControlJson = (response: ServerResponse, value: unknown): void => {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(value));
};

export const readControlBody = async <Schema extends z.ZodType>(
  request: IncomingMessage,
  schema: Schema,
): Promise<z.output<Schema>> => {
  const bytes = await readBody(request, MAX_CONTROL_BODY_BYTES);
  return parseBody(bytes.toString("utf8"), schema);
};

export interface ControlRouteOptions {
  controlled: Controlled;
  /** Opens the control page, for the commands `open` and `unlock` and for `tabgate://open`. */
  showPage: (byPerson: boolean, warning?: Site) => Promise<void>;
}

type ControlRoute = Route<[Controller]>;

const done = (response: ServerResponse): void => {
  sendControlJson(response, {});
};

const notOpen = (): ApiError =>
  new ApiError("not_found", "That connection request is no longer open.");

const connectionRoutes = ({ apps, connectRequests }: Controlled): ControlRoute[] => [
  {
    handle: async ({ request, response }) => {
      const { code } = await readControlBody(request, allowRequestSchema);
      if (!connectRequests.allow(code)) {
        throw notOpen();
      }
      done(response);
    },
    method: "POST",
    path: "/control/connect/allow",
  },
  {
    handle: async ({ request, response }) => {
      const { code } = await readControlBody(request, denyRequestSchema);
      if (!connectRequests.deny(code)) {
        throw notOpen();
      }
      done(response);
    },
    method: "POST",
    path: "/control/connect/deny",
  },
  {
    handle: ({ id, response }) => {
      if (!apps.remove(id)) {
        throw new ApiError("app_not_found", "There is no such connected program.");
      }
      done(response);
    },
    method: "DELETE",
    path: /^\/control\/apps\/([\w-]+)$/,
  },
];

const chromeRoutes = ({
  controlled: { accounts, api, extension, recipes, warnings },
  showPage,
}: ControlRouteOptions): ControlRoute[] => [
  {
    handle: ({ response }) => {
      sendControlJson(response, extension.startPairing());
    },
    method: "POST",
    path: "/control/pair",
  },
  {
    handle: async ({ response }) => {
      await extension.unpair();
      done(response);
    },
    method: "POST",
    path: "/control/unpair",
  },
  {
    handle: ({ response }) => {
      api.stop();
      done(response);
    },
    method: "POST",
    path: "/control/stop",
  },
  {
    handle: async ({ id, request, response }, controller) => {
      // Only a person's click lifts a warning. A command can come from any program.
      if (controller !== "page") {
        throw new ApiError("forbidden", "A warning can only be lifted on the control page.");
      }
      const site = parseValue(id, z.enum(SITES));
      const { warningId } = await readControlBody(request, unlockRequestSchema);
      const warning = warnings.find(site);
      if (warning && warning.id !== warningId) {
        throw new ApiError("warning_changed", "There is a newer warning. Look at the site again.");
      }
      warnings.lift(site);
      done(response);
    },
    method: "POST",
    path: /^\/control\/warnings\/(\w+)\/unlock$/,
  },
  {
    handle: async ({ id, response }) => {
      await showPage(false, parseValue(id, z.enum(SITES)));
      done(response);
    },
    method: "POST",
    path: /^\/control\/warnings\/(\w+)\/show$/,
  },
  {
    handle: async ({ request, response }) => {
      const asked = await readControlBody(request, accountsRequestSchema);
      accounts.write(parseValue(asked.accounts, accountsSchema));
      done(response);
    },
    method: "PUT",
    path: "/control/accounts",
  },
  {
    handle: ({ response }) => {
      sendControlJson(response, { cleared: recipes.clear() });
    },
    method: "DELETE",
    path: "/control/recipes",
  },
];

const keyRoutes = ({ api }: Controlled): ControlRoute[] => [
  {
    handle: ({ response }) => {
      sendControlJson(response, { text: api.setup() ?? "The API is not on." });
    },
    method: "GET",
    path: "/control/setup",
  },
  {
    handle: async ({ response }) => {
      const door = await api.renewToken();
      if (door.state === "unavailable") {
        throw new ApiError("server_error", door.problem);
      }
      done(response);
    },
    method: "POST",
    path: "/control/key",
  },
];

const updateRoutes = ({ shutdown, updates }: Controlled): ControlRoute[] => [
  {
    handle: async ({ response }) => {
      await updates.check();
      done(response);
    },
    method: "POST",
    path: "/control/update/check",
  },
  {
    handle: async ({ request, response }) => {
      const { checkAutomatically } = await readControlBody(request, updateSettingsSchema);
      updates.setAutomatic(checkAutomatically);
      done(response);
    },
    method: "PUT",
    path: "/control/update/settings",
  },
  {
    handle: async ({ response }) => {
      await updates.install();
      // The installer replaces the files of this program, so it ends after the answer left.
      response.once("finish", shutdown);
      done(response);
    },
    method: "POST",
    path: "/control/update/install",
  },
  {
    handle: ({ response }) => {
      updates.dismissExtensionNotice();
      done(response);
    },
    method: "POST",
    path: "/control/update/dismiss-extension-notice",
  },
];

const programRoutes = ({ autostart, shutdown, videos }: Controlled): ControlRoute[] => [
  {
    handle: async ({ request, response }) => {
      const { maxPerRun } = await readControlBody(request, videoLimitRequestSchema);
      videos.limit.write(maxPerRun);
      done(response);
    },
    method: "PUT",
    path: "/control/videos",
  },
  // On its own, because reading it asks the system.
  {
    handle: async ({ response }) => {
      sendControlJson(response, { state: await autostart.status() });
    },
    method: "GET",
    path: "/control/autostart",
  },
  {
    handle: async ({ request, response }) => {
      const { isOn } = await readControlBody(request, autostartRequestSchema);
      await (isOn ? autostart.enable() : autostart.disable());
      sendControlJson(response, { state: await autostart.status() });
    },
    method: "PUT",
    path: "/control/autostart",
  },
  {
    handle: ({ response }) => {
      response.once("finish", shutdown);
      done(response);
    },
    method: "POST",
    path: "/control/shutdown",
  },
];

export const controlRoutes = ({ controlled, showPage }: ControlRouteOptions): ControlRoute[] => [
  {
    handle: ({ response }) => {
      sendControlJson(response, toView(controlled));
    },
    method: "GET",
    path: "/control/state",
  },
  {
    handle: async ({ response }, controller) => {
      if (controller !== "cli") {
        throw new ApiError("forbidden", "The page is already open.");
      }
      await showPage(true);
      done(response);
    },
    method: "POST",
    path: "/control/open",
  },
  // For `tabgate://open`, which any website can trigger: it does not count as the person.
  {
    handle: async ({ response }) => {
      await showPage(false);
      done(response);
    },
    method: "POST",
    path: "/control/open-from-link",
  },
  ...connectionRoutes(controlled),
  ...chromeRoutes({ controlled, showPage }),
  ...keyRoutes(controlled),
  ...updateRoutes(controlled),
  ...programRoutes(controlled),
];
