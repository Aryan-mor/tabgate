import { describe, expect, it } from "vitest";
import { asPlainWarning, siteWarning, UsageLimitProblem } from "./page-problem";
import { findWarning, isUnchargedUsageLimit } from "./warnings";

describe("warnings", () => {
  it.each([
    "We detected unusual activity on your account.",
    "You have reached your daily limit",
    "Quota exceeded. Try again later",
    "Too many requests",
  ])("stop the work: %s", (text) => {
    expect(findWarning(["Saved", text])).toBe(text);
  });

  it("leave normal messages alone", () => {
    expect(findWarning(["Generating", "Failed. You have not been charged.", ""])).toBeUndefined();
  });
});

const USAGE_LIMIT =
  "You've reached your usage limit. You have not been charged for this generation.";

describe("the usage limit of an account", () => {
  it("is the one where Flow says that it charged nothing", () => {
    expect(isUnchargedUsageLimit(USAGE_LIMIT)).toBe(true);
    expect(siteWarning("Flow", USAGE_LIMIT)).toBeInstanceOf(UsageLimitProblem);
  });

  it("is judged by the whole text, however long", () => {
    const long = `You've reached your usage limit. ${"Try later. ".repeat(40)}You have not been charged.`;
    expect(siteWarning("Flow", long)).toBeInstanceOf(UsageLimitProblem);
  });

  it.each([
    "You've reached your usage limit.",
    "You have not been charged for this generation.",
    "You have reached your daily limit. You have not been charged.",
    `Unusual activity. ${USAGE_LIMIT}`,
    `Your account is restricted. ${USAGE_LIMIT}`,
  ])("is no other text: %s", (text) => {
    expect(isUnchargedUsageLimit(text)).toBe(false);
  });

  it("comes after a warning about how the account is used", () => {
    const abuse = "We detected unusual activity.";
    expect(findWarning([USAGE_LIMIT, abuse])).toBe(abuse);
  });

  it("is an ordinary warning when something else may run", () => {
    const plain = asPlainWarning(siteWarning("Flow", USAGE_LIMIT));
    expect(plain).not.toBeInstanceOf(UsageLimitProblem);
    expect(plain).toMatchObject({ isWarning: true, setback: null });
  });
});
