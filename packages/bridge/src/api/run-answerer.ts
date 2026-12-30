import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { createActivity } from "./activity";
import { ApiError } from "./api-error";
import { sendError, sendJson } from "./http";
import { createKeptRuns } from "./kept-runs";
import type { Plan } from "./run";
import { openStream } from "./sse";

/** Who asked for what. The bytes are the body, unless the plan says what else makes it the same. */
export interface Asked {
  appId: string;
  bytes: Buffer;
  pathname: string;
  response: ServerResponse;
}

export type AnswerRun = (asked: Asked, plan: Plan) => void;

interface AnswererOptions {
  activity: ReturnType<typeof createActivity>;
  isClosing: () => boolean;
}

/** Starts the job of a plan, or joins the one that is kept, and sends its outcome. */
export const createRunAnswerer = ({ activity, isClosing }: AnswererOptions): AnswerRun => {
  const attach = createKeptRuns();

  return ({ appId, bytes, pathname, response }, { content, start, streamError }) => {
    // The caller can have left while the request was read.
    if (response.destroyed) {
      return;
    }
    if (isClosing()) {
      throw new ApiError("request_stopped", "The API was turned off.");
    }
    const hash = createHash("sha256")
      .update(content ?? bytes)
      .digest("hex");
    const { delivered, left, run } = attach(appId, `${pathname}\n${hash}`, () =>
      activity.track(start(activity.changed)),
    );
    response.once("finish", delivered);
    response.once("close", () => {
      if (!response.writableFinished) {
        left();
      }
    });
    const write = streamError ? openStream(response) : undefined;
    void run.outcome.then((outcome) => {
      if (response.destroyed) {
        return;
      }
      if (write && streamError) {
        write(outcome.ok ? outcome.reply.events : [streamError(outcome.error)]);
      } else if (outcome.ok) {
        sendJson(response, 200, outcome.reply.body);
      } else {
        sendError(response, outcome.error);
      }
    });
  };
};
