import { describe, expect, it, vi } from "vitest";
import { createPageJob } from "./page-job";
import { PageProblem, siteWarning } from "./page-problem";

vi.mock("./banner", () => ({ openBanner: () => ({ remove: vi.fn(), show: vi.fn() }) }));

const usageLimit = siteWarning(
  "Flow",
  "You've reached your usage limit. You have not been charged for this generation.",
);
const abuse = siteWarning("Flow", "We detected unusual activity.");
const other = new PageProblem("Flow did not answer.");

/** What the page reports when the job ends with `cause` while `shown` is on the page. */
const failWith = async (cause: Error, shown?: PageProblem): Promise<unknown> => {
  const sent: unknown[] = [];
  const job = createPageJob<"making", unknown>({
    bannerTexts: { making: "Making" },
    port: {
      onDisconnect: { addListener: () => undefined },
      postMessage: (message: unknown) => sent.push(message),
    } as unknown as chrome.runtime.Port,
    readWarning: () => shown,
    toFailed: ({ accountIssue, isWarning }) => ({ accountIssue, isWarning }),
    toStep: () => "step",
  });
  await job.run("id", ({ commit }) => {
    commit();
    return Promise.reject(cause);
  });
  return sent.at(-1);
};

describe("what a page says about the account", () => {
  it("names a usage limit that ended the job", async () => {
    expect(await failWith(usageLimit)).toEqual({ accountIssue: "usedUp", isWarning: true });
    expect(await failWith(usageLimit, usageLimit)).toEqual({
      accountIssue: "usedUp",
      isWarning: true,
    });
  });

  it("stays a plain warning when another warning shows, or something else ended the job", async () => {
    const plain = { accountIssue: undefined, isWarning: true };
    expect(await failWith(usageLimit, abuse)).toEqual(plain);
    expect(await failWith(abuse, usageLimit)).toEqual(plain);
    expect(await failWith(other, usageLimit)).toEqual(plain);
  });

  it("says when the account did not open", async () => {
    const wrong = new PageProblem("Wrong account", false, "wrongAccount");
    expect(await failWith(wrong)).toEqual({ accountIssue: "notOpen", isWarning: false });
  });
});
