import { createHmac } from "node:crypto";
import { z } from "zod";
import { hex32Schema } from "@packages/protocol/messages";
import { ApiError } from "../api-error";
import { SETUP_APP_ID, type AppBook } from "../apps/app-book";
import { parseBody, readBody, sendJson } from "../http";
import type { Route } from "../route";
import { MAX_OPEN_BODY_BYTES } from "./connect-routes";

const proveSchema = z.object({
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
  app_id: z.string().max(100),
  nonce: hex32Schema,
});

/** What only someone who knows the key can make. */
export const serverProof = (key: string, nonce: string): string =>
  createHmac("sha256", key).update(`tabgate-server\n${nonce}`).digest("hex");

/** `POST /tabgate/v1/prove`, so that an app can check the server before it sends its key. */
export const proveRoutes = (apps: AppBook, setupToken: string): Route<[]>[] => [
  {
    handle: async ({ request, response }) => {
      const bytes = await readBody(request, MAX_OPEN_BODY_BYTES);
      const { app_id: appId, nonce } = parseBody(bytes.toString("utf8"), proveSchema);
      const key = appId === SETUP_APP_ID ? setupToken : apps.keyOf(appId);
      if (!key) {
        throw new ApiError("app_not_found", "There is no such connection.");
      }
      sendJson(response, 200, { proof: serverProof(key, nonce) });
    },
    method: "POST",
    path: "/tabgate/v1/prove",
  },
];
