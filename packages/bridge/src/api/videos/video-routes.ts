import { z } from "zod";
import { MAX_FILE_BYTES, MAX_VIDEO_FRAMES } from "@packages/protocol/limits";
import type { JobDoor } from "../../extension-link/chrome-jobs";
import { ApiError } from "../api-error";
import type { Caller } from "../apps/app-book";
import { MAX_CHAT_BODY_BYTES } from "../chat/chat-routes";
import { parseValue, readBody, sendJson } from "../http";
import type { FlowProjectStore } from "../pictures/flow-project";
import type { ProjectBook } from "../projects/project-book";
import type { Route } from "../route";
import type { AnswerRun } from "../run-answerer";
import { readTabgateHeaders } from "../tabgate-headers";
import { planVideo, type VideoOptions } from "./ask-flow-video";
import { readVideoRequest } from "./video-request";

/** Both frames as base64, which is a third longer than their bytes. */
const MAX_VIDEO_BODY_BYTES =
  Math.ceil((MAX_VIDEO_FRAMES * MAX_FILE_BYTES * 4) / 3) + MAX_CHAT_BODY_BYTES;

interface VideoRouteOptions {
  answer: AnswerRun;
  jobs: JobDoor;
  /** For requests that name no project. */
  project: FlowProjectStore;
  projects: ProjectBook;
  /** Without it, the program offers no videos. */
  videos?: VideoOptions | undefined;
}

const requireVideos = (videos: VideoOptions | undefined): VideoOptions => {
  if (!videos) {
    throw new ApiError("unsupported_parameter", "This program cannot make videos.");
  }
  return videos;
};

export const videoRoutes = ({
  answer,
  jobs,
  project,
  projects,
  videos,
}: VideoRouteOptions): Route<[Caller]>[] => [
  {
    handle: async ({ pathname, request, response }, { appId }) => {
      const bytes = await readBody(request, MAX_VIDEO_BODY_BYTES);
      const task = await readVideoRequest(bytes, request.headers["content-type"] ?? "");
      const headers = readTabgateHeaders(request.headers);
      const id = headers.requestId;
      if (id === undefined) {
        throw new ApiError(
          "invalid_request",
          "A video needs X-Tabgate-Request-Id, so that it is never paid for twice.",
        );
      }
      const target = headers.project ? projects.target(appId, headers.project) : project;
      const plan = planVideo(jobs, target, requireVideos(videos), {
        accounts: headers.accounts,
        key: { appId, id },
        task,
      });
      answer({ appId, bytes, headers, pathname, response }, plan);
    },
    method: "POST",
    path: "/v1/videos/generations",
  },
  {
    handle: ({ id, response }, { appId }) => {
      const { store } = requireVideos(videos);
      const key = { appId, id: parseValue(id, z.uuid().toLowerCase()) };
      const record = store.find(key);
      if (!record) {
        throw new ApiError("not_found", "Nothing was sent to Flow with this id.");
      }
      const { credits, error, file } = record;
      const unfinished = error ? "failed" : "sent";
      sendJson(response, 200, {
        bytes: file?.bytes ?? null,
        credits,
        error,
        id: key.id,
        mediaType: file?.mediaType ?? null,
        object: "tabgate.video",
        path: file ? store.pathOf(key) : null,
        status: file ? "done" : unfinished,
      });
    },
    method: "GET",
    path: /^\/tabgate\/v1\/videos\/([\w-]+)$/,
  },
];
