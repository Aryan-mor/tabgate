import type { JobDoor } from "../../extension-link/chrome-jobs";
import type { Caller } from "../apps/app-book";
import { readBody, sendJson } from "../http";
import type { Route } from "../route";
import type { Plan } from "../run";
import type { AnswerRun } from "../run-answerer";
import { readTabgateHeaders, type TabgateHeaders } from "../tabgate-headers";
import { planChatCompletion } from "./chat-completions";
import { createConversation, readConversation } from "./conversation-routes";
import type { ConversationBook, ConversationBooks } from "./conversations";
import { planResponse } from "./responses";

/** A chat request carries the whole history, so this is far above one message. */
export const MAX_CHAT_BODY_BYTES = 4 * 1024 * 1024;

interface ChatRouteOptions {
  answer: AnswerRun;
  books: ConversationBooks;
  jobs: JobDoor;
}

type Planner = (
  jobs: JobDoor,
  book: ConversationBook,
  body: string,
  headers: TabgateHeaders,
) => Plan;

export const chatRoutes = ({ answer, books, jobs }: ChatRouteOptions): Route<[Caller]>[] => {
  const ask = (path: string, plan: Planner): Route<[Caller]> => ({
    handle: async ({ pathname, request, response }, { appId }) => {
      const bytes = await readBody(request, MAX_CHAT_BODY_BYTES);
      const headers = readTabgateHeaders(request.headers);
      const asked = { appId, bytes, headers, pathname, response };
      answer(asked, plan(jobs, books.forApp(appId), bytes.toString("utf8"), headers));
    },
    method: "POST",
    path,
  });

  return [
    ask("/v1/chat/completions", planChatCompletion),
    ask("/v1/responses", planResponse),
    {
      handle: async ({ request, response }, { appId }) => {
        const bytes = await readBody(request, MAX_CHAT_BODY_BYTES);
        const body = bytes.toString("utf8");
        sendJson(response, 200, createConversation(books.forApp(appId), body));
      },
      method: "POST",
      path: "/v1/conversations",
    },
    {
      handle: ({ id, response }, { appId }) => {
        sendJson(response, 200, readConversation(books.forApp(appId), id));
      },
      method: "GET",
      path: /^\/v1\/conversations\/([\w-]+)$/,
    },
  ];
};
