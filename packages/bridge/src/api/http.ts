import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { APP_HOST } from "@packages/protocol/address";
import { ApiError } from "./api-error";
import { findCaller, type AppBook, type Caller } from "./apps/app-book";
import { toWireJson } from "./wire";

/** Keeps websites out, also one whose name was pointed at this computer. */
export const checkLocal = (request: IncomingMessage, port: number): void => {
  const { host, origin } = request.headers;
  if (host !== `${APP_HOST}:${port}` && host !== `localhost:${port}`) {
    throw new ApiError("forbidden", "Use the address 127.0.0.1.");
  }
  // Programs send neither. A `no-cors` GET of a website sends no `Origin`, but the other one.
  const site = request.headers["sec-fetch-site"];
  if (origin !== undefined || (site !== undefined && site !== "none")) {
    throw new ApiError("forbidden", "Websites cannot use this.");
  }
};

/** Only a program that has a key gets further. Checked before the body. */
export const checkCaller = (
  request: IncomingMessage,
  setupToken: string,
  apps: AppBook,
): Caller => {
  const caller = findCaller(request.headers.authorization, setupToken, apps);
  if (!caller) {
    throw new ApiError("invalid_api_key", "The API key is missing or wrong.");
  }
  return caller;
};

export const readBody = async (request: IncomingMessage, maxBytes: number): Promise<Buffer> => {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > maxBytes) {
      throw new ApiError("invalid_request", "The request is too large.");
    }
    parts.push(part);
  }
  return Buffer.concat(parts);
};

export const parseValue = <Schema extends z.ZodType>(
  value: unknown,
  schema: Schema,
): z.output<Schema> => {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError("invalid_request", z.prettifyError(result.error));
  }
  return result.data;
};

export const parseBody = <Schema extends z.ZodType>(
  body: string,
  schema: Schema,
): z.output<Schema> => {
  let value: unknown;
  try {
    value = JSON.parse(body === "" ? "{}" : body);
  } catch {
    throw new ApiError("invalid_request", "The body is not valid JSON.");
  }
  return parseValue(value, schema);
};

export const sendJson = (response: ServerResponse, status: number, value: unknown): void => {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(toWireJson(value));
};

export const sendError = (response: ServerResponse, error: ApiError): void => {
  if (!error.isRepeatable) {
    response.setHeader("x-should-retry", "false");
  }
  sendJson(response, error.status, { error: error.body });
};
