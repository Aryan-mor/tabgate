import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall, type TestAnswer } from "../test-call";

const hello = [{ content: "Hello", role: "user" }];

let gemini: FakeExtension;

beforeEach(async () => {
  gemini = await startFakeExtension();
});

afterEach(() => gemini.door.close());

const ask = (
  chat: string | undefined,
  body: object = { messages: hello },
  path = "/v1/chat/completions",
): Promise<TestAnswer> =>
  testCall(gemini.door.port, path, {
    body: { model: "gemini-web", ...body },
    headers: { ...(chat && { "x-tabgate-chat": chat }) },
    key: TOKEN,
    method: "POST",
  });

const chats = () => gemini.messages.map(({ chat }) => chat);

/** Answers the only message from a chat other than the one it was sent to. */
const answerElsewhere = async (): Promise<void> => {
  await vi.waitFor(() => {
    expect(gemini.messages).toHaveLength(1);
  });
  const [order] = gemini.messages;
  if (order) {
    gemini.answer(order, "moved", "/app/other");
  }
};

describe("a named chat", () => {
  it("gets all given messages, and is named in the answer", async () => {
    const messages = [...hello, { content: "Hi", role: "assistant" }, ...hello];
    const answer = await ask("/app/kept", { messages });
    expect(answer.status).toBe(200);
    expect(answer.headers["x-tabgate-chat"]).toBe("/app/kept");
    expect(chats()).toEqual(["/app/kept"]);
    expect(gemini.messages[0]?.prompt).toBe("User: Hello\n\nAssistant: Hi\n\nUser: Hello");
  });

  it("is new when asked for", async () => {
    await ask(undefined);
    const answer = await ask("new");
    expect(answer.headers["x-tabgate-chat"]).toBe("/app/chat2");
    expect(chats()).toEqual([undefined, undefined]);
  });

  it("may move to another chat without failing", async () => {
    gemini.pace = "preparing";
    const answer = ask("/app/gone");
    await answerElsewhere();
    expect((await answer).status).toBe(200);
    expect((await answer).headers["x-tabgate-chat"]).toBe("/app/other");
  });

  it("is named before the stream starts", async () => {
    const answer = await testStream("/app/kept");
    expect(answer.headers.get("x-tabgate-chat")).toBe("/app/kept");
    expect(await answer.text()).toContain("[DONE]");
  });

  it("works with the Responses API, but not together with a conversation", async () => {
    const answer = await ask("/app/kept", { input: "Hello" }, "/v1/responses");
    expect(answer.headers["x-tabgate-chat"]).toBe("/app/kept");
    const both = await ask("/app/kept", { conversation: "c", input: "Hi" }, "/v1/responses");
    expect(both.body).toMatchObject({ error: { code: "invalid_request" } });
  });

  it("is not guessed by history once a named message went in", async () => {
    await ask(undefined);
    await ask("/app/chat1");
    await ask(undefined, {
      messages: [...hello, { content: "answer 1", role: "assistant" }, ...hello],
    });
    expect(chats()).toEqual([undefined, "/app/chat1", undefined]);
  });

  it("without the header, a moved chat still fails", async () => {
    await ask(undefined);
    gemini.pace = "preparing";
    const answer = ask(undefined, {
      messages: [...hello, { content: "answer 1", role: "assistant" }, ...hello],
    });
    await vi.waitFor(() => {
      expect(gemini.messages).toHaveLength(2);
    });
    const [, order] = gemini.messages;
    if (order) {
      gemini.answer(order, "moved", "/app/other");
    }
    expect((await answer).body).toMatchObject({ error: { code: "conversation_not_found" } });
  });
});

const testStream = (chat: string): Promise<Response> =>
  fetch(`${gemini.url}/chat/completions`, {
    body: JSON.stringify({ messages: hello, model: "gemini-web", stream: true }),
    headers: { authorization: `Bearer ${TOKEN}`, "x-tabgate-chat": chat },
    method: "POST",
  });
