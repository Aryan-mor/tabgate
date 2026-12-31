import type { ApiActivity } from "@packages/bridge/api/activity";
import type { ExtensionStatus } from "@packages/bridge/extension-link/extension-link";
import { progressText } from "@packages/bridge/step-texts";
import { SITE_NAMES, SITES, type WarningLock } from "@packages/bridge/warnings/warning-lock";

const EXTENSION = {
  connected: "connected",
  offline: "paired, waiting for Chrome",
  unpaired: 'not paired. Type "pair" for a code',
} as const;

export const describeExtension = (status: ExtensionStatus): string =>
  `Chrome extension: ${status.state === "unavailable" ? status.problem : EXTENSION[status.state]}`;

export const describeActivity = ({ running, waiting }: ApiActivity): string => {
  const now = running ? progressText(running) : "No request is running.";
  return waiting > 0 ? `${now} (${waiting} waiting)` : now;
};

export const describeWarnings = (warnings: WarningLock): string[] =>
  SITES.flatMap((site) => {
    const problem = warnings.read(site);
    return problem === undefined
      ? []
      : [
          `${SITE_NAMES[site]} warned: ${problem}`,
          `Look at it in ${SITE_NAMES[site]}, then click Unlock on tabgate's control page.`,
        ];
  });

/** The answer to `unlock`, which only shows the warning. */
export const UNLOCK_ON_PAGE =
  "A warning can only be lifted on tabgate's control page. Look at the site in Chrome, then click Unlock there.";

export const NO_WARNING = "There is no warning of this site.";

export const describeRecipes = (count: number): string =>
  count === 0 ? "Learned clicks: 0" : `Learned clicks: ${count}`;

export const describeRequest = ({ code, name }: { code: string; name: string }): string =>
  `A program that calls itself "${name}" wants to connect. Code ${code}. Answer on the control page, or with "allow ${code}" or "deny ${code}".`;
