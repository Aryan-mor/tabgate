import OpenAI from "openai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createAppBook, type AppBook } from "../apps/app-book";
import { startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall, type TestAnswer, type TestCall } from "../test-call";
import {
  challengeOf,
  CONNECT_TTL_MS,
  createConnectRequests,
  type ConnectRequests,
} from "./connect-requests";
import { serverProof } from "./prove";

const VERIFIER = "f".repeat(64);
const NONCE = "1".repeat(64);
const asked = {
  challenge: challengeOf(VERIFIER),
  name: "Test app",
  permissions: [],
};

const openedSchema = z.object({ code: z.string(), id: z.string() });
const connectedSchema = z.object({
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
  app_id: z.string(),
  key: z.string(),
  permissions: z.array(z.string()),
});

let gemini: FakeExtension;
let apps: AppBook;
let requests: ConnectRequests;
let time: number;

const call = (path: string, options?: TestCall): Promise<TestAnswer> =>
  testCall(gemini.door.port, path, options);
const post = (path: string, body: unknown): Promise<TestAnswer> =>
  call(path, { body, method: "POST" });

const codeOf = ({ body }: TestAnswer): unknown =>
  z.object({ error: z.object({ code: z.string() }) }).parse(body).error.code;

const ask = async () => openedSchema.parse((await post("/tabgate/v1/connect", asked)).body);

const redeem = (id: string, verifier = VERIFIER): Promise<TestAnswer> =>
  post(`/tabgate/v1/connect/${id}/redeem`, { verifier });

const connect = async () => {
  const { code, id } = await ask();
  requests.allow(code);
  return connectedSchema.parse((await redeem(id)).body);
};

const prove = (appId: string): Promise<TestAnswer> =>
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
  post("/tabgate/v1/prove", { app_id: appId, nonce: NONCE });

beforeEach(async () => {
  time = Date.now();
  apps = createAppBook();
  requests = createConnectRequests(() => time);
  gemini = await startFakeExtension({ apps, connectRequests: requests });
});

afterEach(() => gemini.door.close());

describe("connecting", () => {
  it("answers 202 until the person allows, then gives the key once", async () => {
    const opened = await post("/tabgate/v1/connect", asked);
    expect(opened.status).toBe(201);
    const { code, id } = openedSchema.parse(opened.body);
    expect(await redeem(id)).toMatchObject({ body: { status: "waiting" }, status: 202 });
    requests.allow(code);
    const answer = await redeem(id);
    expect(answer.status).toBe(200);
    const { app_id: appId, key, permissions } = connectedSchema.parse(answer.body);
    expect(permissions).toEqual([]);
    expect(key.startsWith(`tg_${appId}_`)).toBe(true);
    expect((await call("/v1/models", { key })).status).toBe(200);
    const again = await redeem(id);
    expect([again.status, codeOf(again)]).toEqual([410, "connect_expired"]);
    expect(apps.list()).toHaveLength(1);
  });

  it("gives no key for a wrong verifier", async () => {
    const { code, id } = await ask();
    requests.allow(code);
    const answer = await redeem(id, "e".repeat(64));
    expect([answer.status, codeOf(answer)]).toEqual([403, "forbidden"]);
    expect(apps.list()).toHaveLength(0);
  });

  it("says when the request was denied or ran out, and then refuses more", async () => {
    const denied = await ask();
    requests.deny(denied.code);
    expect(codeOf(await redeem(denied.id))).toBe("connect_denied");
    const expired = await ask();
    time += CONNECT_TTL_MS;
    expect(codeOf(await redeem(expired.id))).toBe("connect_expired");
    requests.deny((await ask()).code);
    const refused = await post("/tabgate/v1/connect", asked);
    expect([refused.status, codeOf(refused)]).toEqual([409, "connect_busy"]);
    expect(refused.headers["x-should-retry"]).toBe("false");
  });

  it.each([
    ["a long name", { ...asked, name: "a".repeat(41) }],
    ["no challenge", { name: "Test app" }],
    ["an unknown permission", { ...asked, permissions: ["everything"] }],
    ["a body that is too large", { ...asked, more: "a".repeat(5000) }],
  ])("refuses %s", async (_case, body) => {
    const answer = await post("/tabgate/v1/connect", body);
    expect([answer.status, codeOf(answer)]).toEqual([400, "invalid_request"]);
    expect(requests.pending()).toBeUndefined();
  });

  it("lets an app remove itself, after which its key is dead", async () => {
    const { key } = await connect();
    const removed = await call("/tabgate/v1/connection", { key, method: "DELETE" });
    expect(removed).toMatchObject({ body: { deleted: true }, status: 200 });
    expect((await call("/v1/models", { key })).status).toBe(401);
    expect(apps.list()).toEqual([]);
  });

  it("does not let the setup key remove itself", async () => {
    const answer = await call("/tabgate/v1/connection", { key: TOKEN, method: "DELETE" });
    expect([answer.status, codeOf(answer)]).toEqual([403, "permission_missing"]);
    expect((await call("/v1/models", { key: TOKEN })).status).toBe(200);
  });

  it("works with the OpenAI library", async () => {
    const { key } = await connect();
    const client = new OpenAI({ apiKey: key, baseURL: gemini.url });
    expect((await client.models.list()).data).toHaveLength(2);
  });
});

describe("proof", () => {
  it("proves that the server knows the key, without the key being sent", async () => {
    const { app_id: appId, key } = await connect();
    expect((await prove(appId)).body).toEqual({ proof: serverProof(key, NONCE) });
    expect((await prove("setup")).body).toEqual({ proof: serverProof(TOKEN, NONCE) });
  });

  it("is not the same for another key or nonce", () => {
    expect(serverProof("one", NONCE)).not.toBe(serverProof("two", NONCE));
    expect(serverProof("one", NONCE)).not.toBe(serverProof("one", "2".repeat(64)));
  });

  it("says when the connection was removed", async () => {
    const answer = await prove("0".repeat(16));
    expect([answer.status, codeOf(answer)]).toEqual([404, "app_not_found"]);
  });
});

describe("websites", () => {
  const routes = [
    ["GET", "/tabgate/v1/hello"],
    ["POST", "/tabgate/v1/connect"],
    ["POST", "/tabgate/v1/connect/some-id/redeem"],
    ["POST", "/tabgate/v1/prove"],
    ["GET", "/tabgate/v1/status"],
    ["DELETE", "/tabgate/v1/connection"],
    ["GET", "/v1/models"],
    ["POST", "/v1/chat/completions"],
    ["POST", "/v1/responses"],
    ["POST", "/v1/conversations"],
    ["GET", "/v1/conversations/conv_1"],
    ["POST", "/v1/images/generations"],
    ["POST", "/v1/images/edits"],
    ["OPTIONS", "/v1/models"],
  ] as const;

  it.each(routes)("are kept out of %s %s", async (method, path) => {
    const bad: Record<string, string>[] = [
      { origin: "https://example.com" },
      { origin: "null" },
      { host: "example.com" },
      { host: `127.0.0.1.example.com:${gemini.door.port}` },
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-origin" },
    ];
    for (const headers of bad) {
      const answer = await call(path, { headers, key: TOKEN, method });
      expect([answer.status, codeOf(answer)]).toEqual([403, "forbidden"]);
      expect(Object.keys(answer.headers).join()).not.toContain("access-control");
    }
    expect(requests.pending()).toBeUndefined();
  });

  it("takes a request that a person started in the browser, and localhost", async () => {
    const headers = { host: `localhost:${gemini.door.port}`, "sec-fetch-site": "none" };
    expect((await call("/tabgate/v1/hello", { headers })).status).toBe(200);
  });
});
