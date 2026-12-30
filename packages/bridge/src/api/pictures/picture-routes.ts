import type { IncomingMessage } from "node:http";
import { MAX_FILE_BYTES, MAX_REFERENCES } from "@packages/protocol/limits";
import type { JobDoor } from "../../extension-link/chrome-jobs";
import type { Caller } from "../apps/app-book";
import { MAX_CHAT_BODY_BYTES } from "../chat/chat-routes";
import { readBody } from "../http";
import type { ProjectBook } from "../projects/project-book";
import type { Route } from "../route";
import type { AnswerRun } from "../run-answerer";
import { readTabgateHeaders } from "../tabgate-headers";
import { planPicture } from "./ask-flow";
import type { FlowProjectStore } from "./flow-project";
import { readEdit, readGeneration, type PictureTask } from "./picture-request";

/** All reference pictures as base64, which is a third longer than their bytes. */
const MAX_PICTURE_BODY_BYTES =
  Math.ceil((MAX_REFERENCES * MAX_FILE_BYTES * 4) / 3) + MAX_CHAT_BODY_BYTES;

interface PictureRouteOptions {
  answer: AnswerRun;
  jobs: JobDoor;
  /** For requests that name no project. */
  project: FlowProjectStore;
  projects: ProjectBook;
}

type TaskReader = (bytes: Buffer, request: IncomingMessage) => PictureTask | Promise<PictureTask>;

export const pictureRoutes = ({
  answer,
  jobs,
  project,
  projects,
}: PictureRouteOptions): Route<[Caller]>[] => {
  const make = (path: string, read: TaskReader): Route<[Caller]> => ({
    handle: async ({ pathname, request, response }, { appId }) => {
      const bytes = await readBody(request, MAX_PICTURE_BODY_BYTES);
      const task = await read(bytes, request);
      const headers = readTabgateHeaders(request.headers);
      const target = headers.project ? projects.target(appId, headers.project) : project;
      const plan = planPicture(jobs, target, { accounts: headers.accounts, task });
      answer({ appId, bytes, headers, pathname, response }, plan);
    },
    method: "POST",
    path,
  });

  return [
    make("/v1/images/generations", (bytes) => readGeneration(bytes.toString("utf8"))),
    make("/v1/images/edits", (bytes, request) =>
      readEdit(bytes, request.headers["content-type"] ?? ""),
    ),
  ];
};
