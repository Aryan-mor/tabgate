import type { IncomingHttpHeaders } from "node:http";
import { z } from "zod";
import { accountsSchema } from "@packages/protocol/accounts";
import { geminiChatPathSchema } from "@packages/protocol/chat";
import { ApiError } from "./api-error";
import { parseValue } from "./http";

const PREFIX = "x-tabgate-";
const REQUEST_ID = `${PREFIX}request-id`;

export const projectNameSchema = z.string().regex(/^[\w.-]{1,100}$/);

const headersSchema = z.object({
  accounts: z
    .string()
    .transform((list) => list.split(",").map((account) => account.trim()))
    .pipe(accountsSchema.min(1))
    .optional(),
  chat: z.union([z.literal("new"), geminiChatPathSchema]).optional(),
  project: projectNameSchema.optional(),
  requestId: z.uuid().toLowerCase().optional(),
});

export type ChatTarget = NonNullable<z.output<typeof headersSchema>["chat"]>;

/** What a request asks for beyond the OpenAI API. */
export type TabgateHeaders = z.output<typeof headersSchema> & {
  /** Every `X-Tabgate-*` value but the id, to tell requests apart. Empty without any. */
  extras: string;
  /** Answer at once with 202, and let the app ask for the progress. */
  isAsync: boolean;
};

const prefersAsync = (prefer: string | string[] | undefined): boolean =>
  [prefer ?? []]
    .flat()
    .join(",")
    .split(",")
    .some((part) => part.split(";")[0]?.trim().toLowerCase() === "respond-async");

const listExtras = (headers: IncomingHttpHeaders): string => {
  const extras = Object.entries(headers)
    .filter(([name]) => name.startsWith(PREFIX) && name !== REQUEST_ID)
    .sort(([first], [second]) => first.localeCompare(second));
  return extras.length > 0 ? JSON.stringify(extras) : "";
};

export const readTabgateHeaders = (headers: IncomingHttpHeaders): TabgateHeaders => {
  const values = parseValue(
    {
      accounts: headers[`${PREFIX}accounts`],
      chat: headers[`${PREFIX}chat`],
      project: headers[`${PREFIX}project`],
      requestId: headers[REQUEST_ID],
    },
    headersSchema,
  );
  const isAsync = prefersAsync(headers.prefer);
  if (isAsync && values.requestId === undefined) {
    throw new ApiError("invalid_request", "Prefer: respond-async needs X-Tabgate-Request-Id.");
  }
  return { ...values, extras: listExtras(headers), isAsync };
};
