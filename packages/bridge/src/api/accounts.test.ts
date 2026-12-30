import { afterEach, describe, expect, it, vi } from "vitest";
import { startFakeExtension, TOKEN, type FakeExtension } from "./fake-extension";
import { testCall, type TestAnswer } from "./test-call";

const messages = [{ content: "Hello", role: "user" }];

let gemini: FakeExtension;
let allowed: string[];

const start = async (accounts: string[]): Promise<void> => {
  allowed = accounts;
  gemini = await startFakeExtension({
    host: { chromeState: () => "connected", readAccounts: () => allowed, version: "1.0.0" },
  });
};

afterEach(() => gemini.door.close());

const ask = (accounts?: string, content = "Hello"): Promise<TestAnswer> =>
  testCall(gemini.door.port, "/v1/chat/completions", {
    body: { messages: [{ content, role: "user" }], model: "gemini-web" },
    headers: { ...(accounts && { "x-tabgate-accounts": accounts }) },
    key: TOKEN,
    method: "POST",
  });

const used = () => gemini.messages.map(({ accounts }) => accounts);

describe("accounts of a request", () => {
  it("are those of the header when the person allows any", async () => {
    await start([]);
    await ask("b@example.com, a@example.com");
    await ask();
    expect(used()).toEqual([["b@example.com", "a@example.com"], undefined]);
  });

  it("only narrow the list of the person", async () => {
    await start(["a@example.com", "b@example.com"]);
    await ask("c@example.com, b@example.com");
    await ask();
    expect(used()).toEqual([["b@example.com"], ["a@example.com", "b@example.com"]]);
  });

  it("send nothing when none is allowed", async () => {
    await start(["a@example.com"]);
    const refused = await ask("c@example.com");
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ error: { code: "account_not_allowed" } });
    expect(gemini.messages).toHaveLength(0);
  });

  it("are checked again when a waiting request gets its turn", async () => {
    await start(["a@example.com", "b@example.com"]);
    gemini.pace = "preparing";
    const first = ask();
    await vi.waitFor(() => {
      expect(gemini.messages).toHaveLength(1);
    });
    const second = ask("b@example.com", "Next");
    await vi.waitFor(() => {
      expect(gemini.door.activity().waiting).toBe(1);
    });
    allowed = ["a@example.com"];
    const [order] = gemini.messages;
    if (order) {
      gemini.answer(order);
    }
    expect((await first).status).toBe(200);
    expect((await second).body).toMatchObject({ error: { code: "account_not_allowed" } });
    expect(gemini.messages).toHaveLength(1);
  });

  it("do not change a request without the header", async () => {
    await start([]);
    await testCall(gemini.door.port, "/v1/chat/completions", {
      body: { messages, model: "gemini-web" },
      key: TOKEN,
      method: "POST",
    });
    expect(used()).toEqual([undefined]);
  });
});
