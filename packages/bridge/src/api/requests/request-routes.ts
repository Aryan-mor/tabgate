import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { MAX_ANSWER_LENGTH } from "@packages/protocol/limits";
import { ApiError } from "../api-error";
import type { Caller } from "../apps/app-book";
import { MAX_CHAT_BODY_BYTES } from "../chat/chat-routes";
import { parseBody, parseValue, readBody, sendError, sendJson } from "../http";
import type { Exchange, Route } from "../route";
import type { KeptRequest, RequestBook } from "./request-book";
import { requestView } from "./request-view";

const MAX_WAIT_SECONDS = 25;
const REQUEST_PATH = /^\/tabgate\/v1\/requests\/([\w-]+)$/;

const manualAnswerSchema = z.object({
  answer: z
    .string()
    .max(MAX_ANSWER_LENGTH)
    .refine((text) => text.trim().length > 0, { error: "The answer must not be empty." }),
});

const pollSchema = z.object({
  /** The revision the app knows. The answer waits until there is a newer one. */
  after: z.coerce.number().int().min(0).optional(),
  /** In seconds. */
  wait: z.coerce
    .number()
    .min(0)
    .default(0)
    .transform((seconds) => Math.min(seconds, MAX_WAIT_SECONDS)),
});

const readPoll = ({ url = "" }: IncomingMessage): z.output<typeof pollSchema> => {
  const query = new URLSearchParams(url.split("?")[1]);
  return parseValue(Object.fromEntries(query), pollSchema);
};

/** Waits until the request changed, the time is over, or the caller left. */
const waitForChange = async (
  kept: KeptRequest,
  { after, wait }: z.output<typeof pollSchema>,
  response: ServerResponse,
): Promise<void> => {
  if (wait === 0 || after !== kept.revision() || kept.outcome()) {
    return;
  }
  const left = new AbortController();
  response.once("close", () => {
    left.abort();
  });
  await kept.changed(wait * 1000, left.signal);
};

const sendResult = (kept: KeptRequest, response: ServerResponse): void => {
  const outcome = kept.outcome();
  if (!outcome) {
    throw new ApiError("request_not_finished", "There is no result yet.");
  }
  response.once("finish", kept.fetched);
  const chat = kept.run.progress().kind === "message" ? kept.run.opened() : null;
  if (chat) {
    response.setHeader("X-Tabgate-Chat", chat);
  }
  if (outcome.ok) {
    sendJson(response, 200, outcome.reply.body);
  } else {
    sendError(response, outcome.error);
  }
};

/** Progress, result and cancel of the requests that have an id. An app sees only its own. */
export const requestRoutes = (book: RequestBook): Route<[Caller]>[] => {
  const find = ({ id }: Exchange, { appId }: Caller): KeptRequest => {
    const kept = book.find(appId, id.toLowerCase());
    if (!kept) {
      const problem = "There is no such request. Look in Gemini or Flow before you ask again.";
      throw new ApiError("request_not_found", problem);
    }
    kept.polled();
    return kept;
  };

  const cancel = async (exchange: Exchange, caller: Caller): Promise<void> => {
    const kept = find(exchange, caller);
    if (!kept.outcome()) {
      kept.run.cancel();
      await kept.run.outcome;
    }
    sendJson(exchange.response, 200, requestView(kept));
  };

  const manualAnswer = async (exchange: Exchange, caller: Caller): Promise<void> => {
    const kept = find(exchange, caller);
    const bytes = await readBody(exchange.request, MAX_CHAT_BODY_BYTES);
    const { answer } = parseBody(bytes.toString("utf8"), manualAnswerSchema);
    if (kept.run.progress().kind !== "message" || !kept.run.submitAnswer) {
      throw new ApiError("invalid_request", "Only a chat request can take a manual answer.");
    }
    if (kept.outcome() || !kept.run.submitAnswer(answer)) {
      throw new ApiError("request_already_finished", "This request already finished.");
    }
    await kept.run.outcome;
    sendJson(exchange.response, 200, requestView(kept));
  };

  return [
    {
      handle: async (exchange, caller) => {
        const poll = readPoll(exchange.request);
        const kept = find(exchange, caller);
        await waitForChange(kept, poll, exchange.response);
        kept.polled();
        if (!exchange.response.destroyed) {
          sendJson(exchange.response, 200, requestView(kept));
        }
      },
      method: "GET",
      path: REQUEST_PATH,
    },
    {
      handle: (exchange, caller) => {
        sendResult(find(exchange, caller), exchange.response);
      },
      method: "GET",
      path: /^\/tabgate\/v1\/requests\/([\w-]+)\/result$/,
    },
    { handle: cancel, method: "DELETE", path: REQUEST_PATH },
    { handle: cancel, method: "POST", path: /^\/tabgate\/v1\/requests\/([\w-]+)\/cancel$/ },
    {
      handle: manualAnswer,
      method: "POST",
      path: /^\/tabgate\/v1\/requests\/([\w-]+)\/manual-answer$/,
    },
  ];
};
