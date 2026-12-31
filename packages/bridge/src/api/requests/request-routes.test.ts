import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAppBook, type AppBook } from "../apps/app-book";
import { fakePng, startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall, type TestAnswer } from "../test-call";
import type { RequestTimes } from "./request-book";

const picture = { model: "flow-image", prompt: "A red boat" };
const chat = { messages: [{ content: "Hello", role: "user" }], model: "gemini-web" };

let fake: FakeExtension;
let apps: AppBook;

const start = async (requestTimes?: RequestTimes): Promise<void> => {
  apps = createAppBook();
  fake = await startFakeExtension({ apps, ...(requestTimes && { requestTimes }) });
};

beforeEach(() => start());

afterEach(() => fake.door.close());

const post = (
  path: string,
  id: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<TestAnswer> =>
  testCall(fake.door.port, path, {
    body,
    headers: { prefer: "respond-async", "x-tabgate-request-id": id, ...headers },
    key: TOKEN,
    method: "POST",
  });

const draw = (id: string, body: unknown = picture): Promise<TestAnswer> =>
  post("/v1/images/generations", id, body);

const get = (path: string, key = TOKEN): Promise<TestAnswer> =>
  testCall(fake.door.port, `/tabgate/v1/requests/${path}`, { key });

const cancel = (id: string): Promise<TestAnswer> =>
  testCall(fake.door.port, `/tabgate/v1/requests/${id}`, { key: TOKEN, method: "DELETE" });

const pictureCount = (count: number) =>
  vi.waitFor(() => {
    expect(fake.pictures).toHaveLength(count);
  });

const until = (id: string, expected: object) =>
  vi.waitFor(async () => {
    expect((await get(id)).body).toMatchObject(expected);
  });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("an async request", () => {
  it("is accepted at once and shows its steps until the result is there", async () => {
    fake.pace = "pressing";
    const id = randomUUID();
    const accepted = await draw(id);
    expect(accepted.status).toBe(202);
    expect(accepted.headers.location).toBe(`/tabgate/v1/requests/${id}`);
    expect(accepted.body).toMatchObject({
      error: null,
      id,
      kind: "picture",
      object: "tabgate.request",
      sent: false,
      status: "working",
      step: "opening",
    });
    await until(id, { step: "waiting_for_press" });
    expect((await get(`${id}/result`)).body).toMatchObject({
      error: { code: "request_not_finished" },
    });
    const [made] = fake.pictures;
    if (made) {
      fake.make(made, fakePng(768, 1376, 7));
    }
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
    await until(id, { flow_project: "/project/made", sent: true, status: "done" });
    const result = await get(`${id}/result`);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ size: "768x1376" });
  });

  it("waits for a change when asked to", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw(id);
    await pictureCount(1);
    await until(id, { step: "preparing" });
    const { revision } = z.object({ revision: z.number() }).parse((await get(id)).body);
    const waited = get(`${id}?after=${revision}&wait=20`);
    await sleep(50);
    const [made] = fake.pictures;
    if (made) {
      fake.make(made);
    }
    expect((await waited).body).not.toMatchObject({ revision });
  });

  it("answers at once when the app is behind", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw(id);
    expect((await get(`${id}?after=0&wait=20`)).status).toBe(200);
  });

  it("does the work once for one id, and refuses other content under it", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw(id);
    expect((await draw(id)).status).toBe(202);
    const other = await draw(id, { ...picture, prompt: "A blue boat" });
    expect(other.status).toBe(409);
    expect(other.body).toMatchObject({ error: { code: "request_id_used" } });
    await pictureCount(1);
  });

  it("gives a waiting caller with the same id the same picture", async () => {
    const id = randomUUID();
    await draw(id);
    await until(id, { status: "done" });
    const same = await testCall(fake.door.port, "/v1/images/generations", {
      body: picture,
      headers: { "x-tabgate-request-id": id },
      key: TOKEN,
      method: "POST",
    });
    expect(same.status).toBe(200);
    expect(fake.pictures).toHaveLength(1);
  });

  it("can be cancelled, and cancelled again", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw(id);
    await until(id, { step: "preparing" });
    const cancelled = { sent: true, status: "cancelled" };
    expect((await cancel(id)).body).toMatchObject(cancelled);
    expect((await cancel(id)).body).toMatchObject(cancelled);
    const posted = await testCall(fake.door.port, `/tabgate/v1/requests/${id}/cancel`, {
      key: TOKEN,
      method: "POST",
    });
    expect(posted.body).toMatchObject(cancelled);
    expect(fake.stopped).toHaveLength(1);
    expect((await get(`${id}/result`)).body).toMatchObject({ error: { code: "request_stopped" } });
  });

  it("waits in line, and nothing is sent when it is cancelled there", async () => {
    fake.pace = "preparing";
    await draw(randomUUID());
    const second = randomUUID();
    const queued = await draw(second, { ...picture, prompt: "Next" });
    expect(queued.body).toMatchObject({ status: "waiting", step: "in_line" });
    expect((await cancel(second)).body).toMatchObject({ sent: false, status: "cancelled" });
    await pictureCount(1);
  });

  it("keeps the failure for the app", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw(id);
    await pictureCount(1);
    const [made] = fake.pictures;
    if (made) {
      fake.failPicture(made);
    }
    await until(id, { error: { code: "page_failed" }, status: "failed" });
    expect((await get(`${id}/result`)).status).toBe(422);
  });

  it("is not accepted when nothing can start", async () => {
    fake.warnings.lock("flow", "Unusual activity");
    const id = randomUUID();
    const refused = await draw(id);
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ error: { code: "site_warning" } });
    expect((await get(id)).body).toMatchObject({ error: { code: "request_not_found" } });
  });

  it("belongs to its app", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw(id);
    const { key } = apps.add("Other", []);
    expect((await get(id, key)).status).toBe(404);
  });

  it("works for a chat, and names the chat that was used", async () => {
    const id = randomUUID();
    const accepted = await post("/v1/chat/completions", id, chat);
    expect(accepted.body).toMatchObject({ kind: "chat" });
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
    await until(id, { gemini_chat: "/app/chat1", status: "done" });
    const result = await get(`${id}/result`);
    expect(result.headers["x-tabgate-chat"]).toBe("/app/chat1");
    expect(result.body).toMatchObject({ object: "chat.completion" });
  });

  it.each<{ body: object; headers: Record<string, string> }>([
    { body: chat, headers: { "x-tabgate-request-id": "" } },
    { body: { ...chat, stream: true }, headers: {} },
  ])("is refused without an id or with a stream %#", async ({ body, headers }) => {
    const refused = await post("/v1/chat/completions", randomUUID(), body, headers);
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ error: { code: "invalid_request" } });
    expect(fake.messages).toHaveLength(0);
  });
});

describe("manual answer", () => {
  const submit = (id: string, body: unknown, key = TOKEN): Promise<TestAnswer> =>
    testCall(fake.door.port, `/tabgate/v1/requests/${id}/manual-answer`, {
      body,
      key,
      method: "POST",
    });

  it("completes a waiting chat request and stops the Chrome job", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await post("/v1/chat/completions", id, chat);
    await until(id, { kind: "chat", step: "preparing" });

    const manual = await submit(id, { answer: '{"ok":true}' });
    expect(manual.status).toBe(200);
    expect(manual.body).toMatchObject({ id, status: "done" });
    expect(fake.stopped).toHaveLength(1);

    const result = await get(`${id}/result`);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      choices: [{ message: { content: '{"ok":true}', role: "assistant" } }],
      object: "chat.completion",
    });
  });

  it("refuses empty answers, picture requests, finished requests, and other apps", async () => {
    fake.pace = "preparing";
    const chatId = randomUUID();
    await post("/v1/chat/completions", chatId, chat);
    await until(chatId, { step: "preparing" });

    const { key: otherKey } = apps.add("Other", []);
    expect((await submit(chatId, { answer: "hi" }, otherKey)).status).toBe(404);
    expect((await submit(chatId, { answer: "   " })).body).toMatchObject({
      error: { code: "invalid_request" },
    });

    const picId = randomUUID();
    await draw(picId);
    expect((await submit(picId, { answer: "hi" })).body).toMatchObject({
      error: { code: "invalid_request" },
    });

    await submit(chatId, { answer: "done" });
    const again = await submit(chatId, { answer: "later" });
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ error: { code: "request_already_finished" } });
  });
});

describe("a request that nobody asks about", () => {
  beforeEach(async () => {
    await fake.door.close();
    await start({ keepMs: 60_000, unpolledMs: 100 });
  });

  it("is cancelled while nothing was sent", async () => {
    fake.pace = "opening";
    const id = randomUUID();
    await draw(id);
    await sleep(250);
    expect((await get(id)).body).toMatchObject({ status: "cancelled" });
  });

  it("goes on once it was sent", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw(id);
    await sleep(250);
    expect((await get(id)).body).toMatchObject({ status: "working" });
  });

  it("is not cancelled while a caller waits for it", async () => {
    fake.pace = "opening";
    const waiting = testCall(fake.door.port, "/v1/images/generations", {
      body: picture,
      headers: { "x-tabgate-request-id": randomUUID() },
      key: TOKEN,
      method: "POST",
    });
    await sleep(250);
    expect(fake.stopped).toHaveLength(0);
    fake.door.stop();
    expect((await waiting).status).toBe(422);
  });
});
