import { z } from "zod";
import { hex32Schema } from "@packages/protocol/messages";
import { ApiError } from "../api-error";
import {
  appNameSchema,
  permissionSchema,
  SETUP_APP_ID,
  type AppBook,
  type Caller,
} from "../apps/app-book";
import { parseBody, readBody, sendJson } from "../http";
import type { Route } from "../route";
import type { ConnectRequests } from "./connect-requests";

/** What a caller without a key may send. */
export const MAX_OPEN_BODY_BYTES = 4 * 1024;

const connectSchema = z.object({
  challenge: hex32Schema,
  name: appNameSchema,
  permissions: z.array(permissionSchema).max(10).default([]),
});

const redeemSchema = z.object({ verifier: z.string().min(1).max(200) });

interface ConnectRouteOptions {
  apps: AppBook;
  requests: ConnectRequests;
}

/** The routes that need no key: asking for a connection and collecting its answer. */
export const connectRoutes = ({ apps, requests }: ConnectRouteOptions): Route<[]>[] => [
  {
    handle: async ({ request, response }) => {
      const bytes = await readBody(request, MAX_OPEN_BODY_BYTES);
      const asked = parseBody(bytes.toString("utf8"), connectSchema);
      sendJson(response, 201, requests.ask(asked));
    },
    method: "POST",
    path: "/tabgate/v1/connect",
  },
  {
    handle: async ({ id, request, response }) => {
      const bytes = await readBody(request, MAX_OPEN_BODY_BYTES);
      const { verifier } = parseBody(bytes.toString("utf8"), redeemSchema);
      const connected = requests.redeem(id, verifier, ({ name, permissions }) => {
        const { app, key } = apps.add(name, permissions);
        return { appId: app.id, key, permissions: app.permissions };
      });
      if (connected) {
        sendJson(response, 200, connected);
      } else {
        sendJson(response, 202, { status: "waiting" });
      }
    },
    method: "POST",
    path: /^\/tabgate\/v1\/connect\/([\w-]+)\/redeem$/,
  },
];

/** `DELETE /tabgate/v1/connection`: the app removes itself. */
export const disconnectRoutes = (apps: AppBook): Route<[Caller]>[] => [
  {
    handle: ({ response }, { appId }) => {
      if (appId === SETUP_APP_ID) {
        const problem = "This key is not a connection. Make a new one in the program instead.";
        throw new ApiError("permission_missing", problem);
      }
      apps.remove(appId);
      sendJson(response, 200, { deleted: true, object: "tabgate.connection" });
    },
    method: "DELETE",
    path: "/tabgate/v1/connection",
  },
];
