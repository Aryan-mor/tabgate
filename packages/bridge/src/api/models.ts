import type { Caller } from "./apps/app-book";
import { CHAT_MODEL } from "./chat/request-parts";
import { sendJson } from "./http";
import { IMAGE_MODEL } from "./pictures/picture-request";
import type { Route } from "./route";

const toModel = (id: string, ownedBy: string): object => ({
  created: 0,
  id,
  object: "model",
  ownedBy,
});

const MODELS = {
  data: [toModel(CHAT_MODEL, "gemini"), toModel(IMAGE_MODEL, "flow")],
  object: "list",
};

/** `GET /v1/models` */
export const modelRoutes: readonly Route<[Caller]>[] = [
  {
    handle: ({ response }) => {
      sendJson(response, 200, MODELS);
    },
    method: "GET",
    path: "/v1/models",
  },
];
