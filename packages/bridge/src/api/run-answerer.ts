import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { createActivity } from "./activity";
import { ApiError } from "./api-error";
import { sendError, sendJson } from "./http";
import { createKeptRuns, type Attachment } from "./kept-runs";
import type { KeptRequest, RequestBook } from "./requests/request-book";
import { requestView } from "./requests/request-view";
import type { Plan, Run } from "./run";
import { openStream, type SseEvent } from "./sse";
import type { TabgateHeaders } from "./tabgate-headers";

/** Who asked for what. The bytes are the body, unless the plan says what else makes it the same. */
export interface Asked {
  appId: string;
  bytes: Buffer;
  headers: TabgateHeaders;
  pathname: string;
  response: ServerResponse;
}

export type AnswerRun = (asked: Asked, plan: Plan) => void;

interface AnswererOptions {
  activity: ReturnType<typeof createActivity>;
  isClosing: () => boolean;
  requests: RequestBook;
}

/** What makes two requests the same. Without `X-Tabgate-*` values, the path and the content. */
const fingerprintOf = ({ bytes, headers, pathname }: Asked, content?: string): string => {
  const hash = createHash("sha256")
    .update(content ?? bytes)
    .digest("hex");
  return [pathname, hash, headers.extras].filter(Boolean).join("\n");
};

/** Names the chat in the answer, for a caller that named one. */
const nameChat = ({ headers, response }: Asked, run: Run): void => {
  const chat = headers.chat ? run.opened() : null;
  if (chat) {
    response.setHeader("X-Tabgate-Chat", chat);
  }
};

const answerWhole = async (asked: Asked, run: Run): Promise<void> => {
  const outcome = await run.outcome;
  const { response } = asked;
  if (response.destroyed) {
    return;
  }
  nameChat(asked, run);
  if (outcome.ok) {
    sendJson(response, 200, outcome.reply.body);
  } else {
    sendError(response, outcome.error);
  }
};

const answerStream = async (
  asked: Asked,
  run: Run,
  streamError: (error: ApiError) => SseEvent,
): Promise<void> => {
  // A header cannot follow once the stream is open, so it then opens when the chat is known.
  if (asked.headers.chat) {
    await Promise.race([run.whenOpened, run.outcome]);
    if (asked.response.destroyed) {
      return;
    }
    nameChat(asked, run);
  }
  const write = openStream(asked.response);
  const outcome = await run.outcome;
  if (!asked.response.destroyed) {
    write(outcome.ok ? outcome.reply.events : [streamError(outcome.error)]);
  }
};

const accept = (response: ServerResponse, kept: KeptRequest): void => {
  kept.detach();
  response.setHeader("Location", `/tabgate/v1/requests/${kept.id}`);
  sendJson(response, 202, requestView(kept));
};

/** Sends the outcome to the caller that waits on its connection. */
const deliver = (
  asked: Asked,
  { delivered, left, run }: Attachment,
  { streamError }: Plan,
): void => {
  const { response } = asked;
  response.once("finish", delivered);
  response.once("close", () => {
    if (!response.writableFinished) {
      left();
    }
  });
  void (streamError ? answerStream(asked, run, streamError) : answerWhole(asked, run));
};

/** Starts the job of a plan, or joins the one that is kept, and sends its outcome. */
export const createRunAnswerer = ({
  activity,
  isClosing,
  requests,
}: AnswererOptions): AnswerRun => {
  const attach = createKeptRuns();

  return (asked, plan) => {
    const { appId, headers, response } = asked;
    // The caller can have left while the request was read.
    if (response.destroyed) {
      return;
    }
    if (isClosing()) {
      throw new ApiError("request_stopped", "The API was turned off.");
    }
    if (headers.isAsync && plan.streamError) {
      throw new ApiError("invalid_request", "An answer cannot be streamed with respond-async.");
    }
    const fingerprint = fingerprintOf(asked, plan.content);
    const start = (onProgress: () => void = () => undefined): Run =>
      activity.track(
        plan.start(() => {
          activity.changed();
          onProgress();
        }),
        appId,
      );

    if (headers.requestId === undefined) {
      deliver(asked, attach(appId, fingerprint, start), plan);
      return;
    }
    const kept = requests.open({ appId, fingerprint, id: headers.requestId }, start);
    if (headers.isAsync) {
      accept(response, kept);
      return;
    }
    deliver(asked, { ...kept.hold(), run: kept.run }, plan);
  };
};
