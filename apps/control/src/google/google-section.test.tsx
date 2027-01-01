import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Control } from "../api/use-control";
import { GoogleSection } from "./google-section";

const control: Control = {
  api: { saveAccounts: vi.fn(), unlock: vi.fn() } as unknown as Control["api"],
  problem: undefined,
  run: vi.fn(),
  view: {
    accounts: [],
    accountsProblem: null,
    usedUpAccounts: [{ account: "a@example.com", message: "Usage limit", until: 1_798_800_000 }],
    warnings: [
      { id: "1", message: "Limit reached", site: "flow" },
      { id: "2", message: "Unusual activity", site: "gemini" },
    ],
  } as unknown as Control["view"],
};

describe("warnings on the page", () => {
  it("highlights the one that the page was opened for, without choosing its button", () => {
    const markup = renderToStaticMarkup(<GoogleSection control={control} shownWarning="gemini" />);
    expect(markup.match(/notice shown/g)).toHaveLength(1);
    expect(markup.indexOf("notice shown")).toBeGreaterThan(markup.indexOf("Limit reached"));
    expect(markup).not.toContain("autofocus");
  });

  it("names the accounts that are left alone, and why", () => {
    const markup = renderToStaticMarkup(
      <GoogleSection control={control} shownWarning={undefined} />,
    );
    expect(markup).toContain("a@example.com");
    expect(markup).toContain("Usage limit");
  });
});
