/** A text in which a site says that a limit is reached, which passes with time. */
const LIMITS = [
  /\b(?:limit|quota)\b.{0,40}\b(?:reached|exceeded|hit)\b/i,
  /\b(?:reached|exceeded|hit)\b.{0,40}\b(?:limit|quota)\b/i,
] as const;

/** A text about how the account is used, which counts more than a limit. */
const ABUSE = [
  /unusual activity/i,
  /too many requests/i,
  /\b(?:suspended|blocked|restricted)\b/i,
] as const;

const WARNINGS = [...ABUSE, ...LIMITS] as const;

const matchesAny = (patterns: readonly RegExp[], text: string): boolean =>
  patterns.some((pattern) => pattern.test(text));

/** The first text in which a site asks the user to slow down or stop, abuse before a limit. */
export const findWarning = (texts: readonly string[]): string | undefined =>
  texts.find((text) => matchesAny(ABUSE, text)) ?? texts.find((text) => matchesAny(LIMITS, text));

/** The usage limit of one account, where Flow itself says that it charged nothing. */
export const isUnchargedUsageLimit = (text: string): boolean =>
  /\busage limit\b/i.test(text) &&
  /\bnot been charged\b/i.test(text) &&
  matchesAny(WARNINGS, text) &&
  !matchesAny(ABUSE, text);
