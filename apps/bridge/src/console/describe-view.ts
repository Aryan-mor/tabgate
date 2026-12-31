import type { ControlView } from "@packages/control-api/view";
import { describeRecipes, describeRequest } from "./describe";

const CHROME = {
  connected: "connected",
  offline: "paired, waiting for Chrome",
  unavailable: "unavailable",
  unpaired: 'not paired. Run "tabgate pair" for a code',
} as const;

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
  version,
  warnings,
}: ControlView): string[] => [
  `tabgate ${version} is running at ${apiUrl}`,
  `Chrome extension: ${CHROME[chrome.state]}`,
  `${activity.running ?? "No request is running."} (${activity.waiting} waiting)`,
  `Connected programs: ${apps.length}`,
  describeRecipes(learnedRecipes),
  accountsProblem ??
    (accounts.length > 0
      ? `Accounts: ${accounts.join(", ")}`
      : "Every signed-in account is allowed."),
  ...warnings.map(({ message, site }) => `Warning of ${site}: ${message}`),
  ...(request ? [describeRequest(request)] : []),
  ...(update.available ? [`Version ${update.available} is there. Run "tabgate update".`] : []),
];
