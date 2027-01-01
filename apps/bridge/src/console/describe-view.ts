import type { ControlView } from "@packages/control-api/view";
import { describeRecipes, describeRequest } from "./describe";

const CHROME = {
  connected: "connected",
  offline: "paired, waiting for Chrome",
  unavailable: "unavailable",
  unpaired: 'not paired. Run "tabgate pair" for a code',
} as const;

export const describeVideos = ({ maxPerRun, used }: ControlView["videos"]): string =>
  `Videos of Flow in this run: ${used} of ${maxPerRun}`;

export const describeUsedUp = (accounts: ControlView["usedUpAccounts"]): string[] =>
  accounts.map(
    ({ account, message, until }) =>
      `${account} is left alone until ${new Date(until * 1000).toLocaleString()}. ${message}`,
  );

export const describeApps = (apps: ControlView["apps"]): string[] =>
  apps.length === 0 ? ["No program is connected."] : apps.map(({ id, name }) => `${id}  ${name}`);

/** The text of `tabgate status`. */
export const describeView = ({
  accounts,
  accountsProblem,
  activity,
  apiUrl,
  apps,
  chrome,
  learnedRecipes,
  request,
  update,
  usedUpAccounts,
  version,
  videos,
  warnings,
}: ControlView): string[] => [
  `tabgate ${version} is running at ${apiUrl}`,
  `Chrome extension: ${CHROME[chrome.state]}`,
  `${activity.running ?? "No request is running."} (${activity.waiting} waiting)`,
  `Connected programs: ${apps.length}`,
  describeRecipes(learnedRecipes),
  describeVideos(videos),
  accountsProblem ??
    (accounts.length > 0
      ? `Accounts: ${accounts.join(", ")}`
      : "Every signed-in account is allowed."),
  ...describeUsedUp(usedUpAccounts),
  ...warnings.map(({ message, site }) => `Warning of ${site}: ${message}`),
  ...(request ? [describeRequest(request)] : []),
  ...(update.available ? [`Version ${update.available} is there. Run "tabgate update".`] : []),
];
