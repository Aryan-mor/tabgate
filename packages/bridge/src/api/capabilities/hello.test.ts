import { afterEach, describe, expect, it } from "vitest";
import { createWarningLock } from "../../warnings/warning-lock";
import { startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall } from "../test-call";

let gemini: FakeExtension;

afterEach(() => gemini.door.close());

describe("hello", () => {
  it("says without a key that the server is here, and nothing secret", async () => {
    gemini = await startFakeExtension({
      host: {
        chromeState: () => "connected",
        readAccounts: () => ["someone@example.com"],
        version: "1.2.3",
        warnings: createWarningLock(),
      },
    });
    const { body, status } = await testCall(gemini.door.port, "/tabgate/v1/hello");
    expect(status).toBe(200);
    expect(body).toEqual({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
      api_version: 1,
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
      chrome: "connected",
      name: "The test",
      object: "tabgate.hello",
      version: "1.2.3",
    });
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("is unavailable for Chrome when the program tells nothing", async () => {
    gemini = await startFakeExtension();
    const { body } = await testCall(gemini.door.port, "/tabgate/v1/hello");
    expect(body).toMatchObject({ chrome: "unavailable" });
  });
});
