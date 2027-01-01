import type { Setback } from "../tabs/page-setback";
import { isUnchargedUsageLimit } from "./warnings";

/** Long enough for what a site says, short enough for an error. */
const MAX_SITE_TEXT = 300;

/** Something in the page that ends the job, in words for the user. */
export class PageProblem extends Error {
  /** The site itself warned about limits or activity. */
  readonly isWarning: boolean;
  /** How the job can be tried again. Null when only the user can fix it. */
  readonly setback: Setback | null;

  constructor(
    problem: string,
    isWarning = false,
    setback: Setback | null = isWarning ? null : "stuck",
  ) {
    super(problem);
    this.isWarning = isWarning;
    this.setback = setback;
  }
}

/** The usage limit of the account that the tab shows, which charged nothing. */
export class UsageLimitProblem extends PageProblem {
  constructor(problem: string) {
    super(problem, true);
  }
}

/** A warning in the words of the site. It is judged by all of them, before they are cut. */
export const siteWarning = (site: string, text: string): PageProblem => {
  const problem = `${site} says: ${text.slice(0, MAX_SITE_TEXT)}`;
  return isUnchargedUsageLimit(text)
    ? new UsageLimitProblem(problem)
    : new PageProblem(problem, true);
};

/** For when something else may have been started, which makes it an ordinary warning. */
export const asPlainWarning = (error: unknown): unknown =>
  error instanceof UsageLimitProblem ? new PageProblem(error.message, true) : error;
