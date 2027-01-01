import { findAll, textOf } from "./dom";
import { siteWarning, type PageProblem } from "./page-problem";
import { findWarning } from "./warnings";

/** The warning that a site shows now, in words for the user. */
export const readNoticeWarning = (site: string, selector: string): PageProblem | undefined => {
  const warning = findWarning(findAll(selector).map(textOf));
  return warning === undefined ? undefined : siteWarning(site, warning);
};
