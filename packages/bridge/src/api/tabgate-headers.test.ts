import { describe, expect, it } from "vitest";
import { readTabgateHeaders } from "./tabgate-headers";

const id = "3f0c4b1e-8f3a-4c57-9f0e-2d7b8a6c5e41";

describe("tabgate headers", () => {
  it("are empty for a request of the OpenAI API", () => {
    expect(readTabgateHeaders({ authorization: "Bearer key" })).toEqual({
      extras: "",
      isAsync: false,
    });
  });

  it("are read", () => {
    const read = readTabgateHeaders({
      prefer: "wait=5, respond-async",
      "x-tabgate-accounts": "A@example.com, b@example.com",
      "x-tabgate-chat": "/app/abc",
      "x-tabgate-project": "story-1",
      "x-tabgate-request-id": id,
    });
    expect(read).toMatchObject({
      accounts: ["a@example.com", "b@example.com"],
      chat: "/app/abc",
      isAsync: true,
      project: "story-1",
      requestId: id,
    });
    expect(read.extras).not.toContain(id);
  });

  it.each([
    { "x-tabgate-accounts": "" },
    { "x-tabgate-accounts": "someone" },
    { "x-tabgate-chat": "https://example.com" },
    { "x-tabgate-project": "a b" },
    { "x-tabgate-request-id": "1" },
    { prefer: "respond-async" },
  ])("refuse %o", (headers) => {
    expect(() => readTabgateHeaders(headers)).toThrow(
      expect.objectContaining({ code: "invalid_request" }),
    );
  });
});
