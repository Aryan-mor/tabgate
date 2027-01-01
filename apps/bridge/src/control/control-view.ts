import type { AccountsFile } from "@packages/bridge/accounts-file";
import type { UsedUpAccounts } from "@packages/bridge/accounts/used-up-accounts";
import { API_PORT, apiUrl } from "@packages/bridge/api/address";
import type { ApiLink } from "@packages/bridge/api/api-link";
import type { AppBook } from "@packages/bridge/api/apps/app-book";
import type { ConnectRequests } from "@packages/bridge/api/connect/connect-requests";
import type { ExtensionLink } from "@packages/bridge/extension-link/extension-link";
import { toProblem } from "@packages/bridge/problem";
import type { RecipeBook } from "@packages/bridge/recipes/recipe-book";
import { progressText } from "@packages/bridge/step-texts";
import { SITES, type WarningLock } from "@packages/bridge/warnings/warning-lock";
import type { ControlView } from "@packages/control-api/view";
import type { Autostart } from "../autostart/autostart";
import type { Bridge } from "../open-bridge";
import type { Updates } from "../update/updates";

/** The parts of the running program that can be seen and controlled. */
export interface Controlled {
  accounts: AccountsFile;
  api: ApiLink;
  apps: AppBook;
  autostart: Autostart;
  connectRequests: ConnectRequests;
  extension: ExtensionLink;
  extensionFolder: string | undefined;
  recipes: RecipeBook;
  shutdown: () => void;
  updates: Updates;
  usedUp: UsedUpAccounts;
  version: string;
  videos: Bridge["videos"];
  warnings: WarningLock;
}

const readAccounts = (
  accounts: AccountsFile,
): Pick<ControlView, "accounts" | "accountsProblem"> => {
  try {
    return { accounts: accounts.read(), accountsProblem: null };
  } catch (error) {
    return { accounts: [], accountsProblem: toProblem(error).problem };
  }
};

export const toView = ({
  accounts,
  api,
  apps,
  connectRequests,
  extension,
  extensionFolder,
  recipes,
  updates,
  usedUp,
  version,
  videos,
  warnings,
}: Controlled): ControlView => {
  const { running, waiting } = api.activity();
  const request = connectRequests.pending();
  return {
    ...readAccounts(accounts),
    activity: { running: running ? progressText(running) : null, waiting },
    apiUrl: apiUrl(api.port() ?? API_PORT),
    apps: apps.list().map((app) => ({ ...app, permissions: [...app.permissions] })),
    chrome: { extensionFolder: extensionFolder ?? null, state: extension.status().state },
    learnedRecipes: recipes.count(),
    request: request ? { ...request, permissions: [...request.permissions] } : null,
    update: updates.view(),
    usedUpAccounts: [...usedUp.list()],
    version,
    videos: { maxPerRun: videos.budget.limit(), used: videos.budget.used() },
    warnings: SITES.flatMap((site) => {
      const warning = warnings.find(site);
      return warning ? [{ ...warning, site }] : [];
    }),
  };
};
