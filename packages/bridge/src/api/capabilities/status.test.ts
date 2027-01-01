import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWarningLock, type WarningLock } from "../../warnings/warning-lock";
import { createAppBook, type AppBook } from "../apps/app-book";
import { startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall, type TestAnswer } from "../test-call";

let gemini: FakeExtension;
let apps: AppBook;
let warnings: WarningLock;

const status = (key?: string): Promise<TestAnswer> =>
  testCall(gemini.door.port, "/tabgate/v1/status", { ...(key && { key }) });

beforeEach(async () => {
  apps = createAppBook();
  warnings = createWarningLock();
  gemini = await startFakeExtension({
    apps,
    host: {
      chromeState: () => "offline",
      readAccounts: () => ["someone@example.com"],
      version: "1.2.3",
      warnings,
    },
  });
});

afterEach(() => gemini.door.close());

describe("status", () => {
  it("needs a key", async () => {
    expect((await status()).status).toBe(401);
    expect((await status("wrong")).status).toBe(401);
  });

  it("tells the app who it is and what is going on", async () => {
    const { app, key } = apps.add("Test app", []);
    warnings.lock("flow", "Unusual activity");
    const answer = await status(key);
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      accounts: ["someone@example.com"],
      app: { id: app.id, name: "Test app", permissions: [] },
      capabilities: [
        "accounts",
        "async_requests",
        "cancel",
        "chat_target",
        "connect",
        "projects",
        "requests",
        "warnings",
      ],
      chrome: "offline",
      limits: {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
        chat_prompt: 31_000,
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
        file_bytes: 31_457_280,
        prompt: 10_000,
        references: 5,
      },
      line: { running: 0, waiting: 0 },
      models: { chat: "gemini-web", picture: "flow-image" },
      object: "tabgate.status",
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
      used_up_accounts: [],
      warnings: [{ id: warnings.find("flow")?.id, message: "Unusual activity", site: "flow" }],
    });
  });

  it("counts what runs", async () => {
    gemini.pace = "preparing";
    const messages = [{ content: "Hi", role: "user" as const }];
    const running = gemini.client.chat.completions
      .create({ messages, model: "gemini-web" }, { maxRetries: 0 })
      .then(undefined, () => undefined);
    await vi.waitFor(() => {
      expect(gemini.messages).toHaveLength(1);
    });
    expect((await status(TOKEN)).body).toMatchObject({
      app: { id: "setup", permissions: [] },
      line: { running: 1, waiting: 0 },
    });
    gemini.door.stop();
    await running;
  });
});
