import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWarningLock, type WarningLock } from "../../warnings/warning-lock";
import { createAppBook, type AppBook } from "../apps/app-book";
import { startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall } from "../test-call";

let fake: FakeExtension;
let apps: AppBook;
let warnings: WarningLock;

beforeEach(async () => {
  apps = createAppBook();
  warnings = createWarningLock();
  fake = await startFakeExtension({
    apps,
    host: { chromeState: () => "connected", readAccounts: () => [], version: "1.0.0", warnings },
  });
  warnings.lock("flow", "Unusual activity");
});

afterEach(() => fake.door.close());

describe("warnings and the API", () => {
  it("lifts no warning for any key", async () => {
    for (const key of [TOKEN, apps.add("Test app", []).key]) {
      const answer = await testCall(fake.door.port, "/tabgate/v1/warnings/flow/unlock", {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
        body: { warning_id: warnings.find("flow")?.id },
        key,
        method: "POST",
      });
      expect(answer.status).toBe(404);
    }
    expect(warnings.read("flow")).toBe("Unusual activity");
  });
});
