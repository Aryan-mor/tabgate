import { z } from "zod";
import { flowProjectPathSchema } from "@packages/protocol/flow-project";
import { ApiError } from "../api-error";
import type { Caller } from "../apps/app-book";
import { parseBody, parseValue, readBody, sendJson } from "../http";
import type { Route } from "../route";
import { projectNameSchema } from "../tabgate-headers";
import type { Project, ProjectBook } from "./project-book";

const MAX_PROJECT_BODY_BYTES = 4 * 1024;
const PROJECT_PATH = /^\/tabgate\/v1\/projects\/([^/]+)$/;

const putSchema = z.object({
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
  flow_project: flowProjectPathSchema.nullish(),
});

const toBody = ({ flowProject, name }: Project): object => ({
  flowProject,
  name,
  object: "tabgate.project",
});

/** `PUT` and `GET /tabgate/v1/projects/{name}` */
export const projectRoutes = (book: ProjectBook): Route<[Caller]>[] => [
  {
    handle: async ({ id, request, response }, { appId }) => {
      const name = parseValue(id, projectNameSchema);
      const bytes = await readBody(request, MAX_PROJECT_BODY_BYTES);
      const body = parseBody(bytes.toString("utf8"), putSchema);
      sendJson(response, 200, toBody(book.put(appId, name, body.flow_project ?? undefined)));
    },
    method: "PUT",
    path: PROJECT_PATH,
  },
  {
    handle: ({ id, response }, { appId }) => {
      const project = book.find(appId, parseValue(id, projectNameSchema));
      if (!project) {
        throw new ApiError("not_found", "There is no such project.");
      }
      sendJson(response, 200, toBody(project));
    },
    method: "GET",
    path: PROJECT_PATH,
  },
];
