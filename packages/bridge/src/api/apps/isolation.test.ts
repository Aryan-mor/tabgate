import OpenAI, { NotFoundError } from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "../chat/conversations";
import { startFakeExtension, type FakeExtension } from "../fake-extension";
import { createAppBook, type AppBook } from "./app-book";

const model = "gemini-web";
const hello = { messages: [{ content: "Hello", role: "user" as const }], model };

let gemini: FakeExtension;
let apps: AppBook;
let saved: readonly Conversation[];
let first: OpenAI;
let second: OpenAI;
let firstId: string;

const connect = (name: string): { appId: string; client: OpenAI } => {
  const { app, key } = apps.add(name, []);
  return { appId: app.id, client: new OpenAI({ apiKey: key, baseURL: gemini.url, maxRetries: 0 }) };
};
const other = { messages: [{ content: "Something else", role: "user" as const }], model };

const messageCount = (count: number) =>
  vi.waitFor(() => {
    expect(gemini.messages).toHaveLength(count);
  });

beforeEach(async () => {
  apps = createAppBook();
  saved = [];
  gemini = await startFakeExtension({
    apps,
    conversations: {
      read: () => saved,
      write: (conversations) => {
        saved = conversations;
      },
    },
  });
  const one = connect("First");
  first = one.client;
  firstId = one.appId;
  second = connect("Second").client;
});

afterEach(() => gemini.door.close());

describe("two apps", () => {
  it("cannot read or continue each other's conversations", async () => {
    const { id } = await first.conversations.create();
    const answer = await first.responses.create({ input: "Hello", model });
    for (const other of [second, gemini.client]) {
      await expect(other.conversations.retrieve(id)).rejects.toThrow(NotFoundError);
      await expect(
        other.responses.create({ conversation: id, input: "Hi", model }),
      ).rejects.toThrow(NotFoundError);
      await expect(
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
        other.responses.create({ input: "Hi", model, previous_response_id: answer.id }),
      ).rejects.toThrow(NotFoundError);
    }
    expect(gemini.messages).toHaveLength(1);
    await expect(first.conversations.retrieve(id)).resolves.toMatchObject({ id });
    expect(saved.map(({ app }) => app)).toEqual([firstId, firstId]);
  });

  it("do not go on in each other's chats by history", async () => {
    await first.chat.completions.create(hello);
    const messages = [
      ...hello.messages,
      { content: "answer 1", role: "assistant" as const },
      { content: "And then?", role: "user" as const },
    ];
    await second.chat.completions.create({ messages, model });
    expect(gemini.messages.at(-1)?.chat).toBeUndefined();
    await first.chat.completions.create({ messages, model });
    expect(gemini.messages.at(-1)?.chat).toBe("/app/chat1");
  });

  it("stop only their own requests when they are removed", async () => {
    gemini.pace = "preparing";
    const running = expect(first.chat.completions.create(hello)).rejects.toThrow("stopped");
    await messageCount(1);
    const waiting = expect(first.chat.completions.create(other)).rejects.toThrow("stopped");
    await vi.waitFor(() => {
      expect(gemini.door.activity().waiting).toBe(1);
    });
    const kept = second.chat.completions.create(hello);
    await vi.waitFor(() => {
      expect(gemini.door.activity().waiting).toBe(2);
    });
    gemini.pace = "answer";
    apps.remove(firstId);
    await running;
    await waiting;
    await expect(kept).resolves.toMatchObject({ object: "chat.completion" });
    // The one that waited was never sent.
    expect(gemini.messages).toHaveLength(2);
  });

  it("do not get each other's kept runs", async () => {
    gemini.pace = "preparing";
    const controller = new AbortController();
    const left = expect(
      first.chat.completions.create(hello, { signal: controller.signal }),
    ).rejects.toThrow();
    await messageCount(1);
    controller.abort();
    await left;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const [order] = gemini.messages;
    if (order) {
      gemini.answer(order, "for the first");
    }
    gemini.pace = "answer";
    const other = await second.chat.completions.create(hello);
    expect(other.choices[0]?.message.content).toBe("answer 2");
    const again = await first.chat.completions.create(hello);
    expect(again.choices[0]?.message.content).toBe("for the first");
    expect(gemini.messages).toHaveLength(2);
  });
});
