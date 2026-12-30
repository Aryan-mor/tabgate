import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConnectRequest } from "./connect-request";

const markup = renderToStaticMarkup(
  <ConnectRequest
    onAllow={vi.fn()}
    onDeny={vi.fn()}
    request={{
      code: "K7QM",
      expiresAt: 0,
      id: "1",
      name: "<b>App</b>",
      permissions: [],
    }}
  />,
);

describe("connection request", () => {
  it("shows the name as plain text, with the code", () => {
    expect(markup).toContain("A program that calls itself");
    expect(markup).toContain("&lt;b&gt;App&lt;/b&gt;");
    expect(markup).toContain("K7QM");
  });

  it("starts with Allow off and no button chosen", () => {
    expect(markup).toContain('disabled="" type="button">Allow');
    expect(markup).not.toContain("autofocus");
    expect(markup).not.toContain("<form");
  });
});
