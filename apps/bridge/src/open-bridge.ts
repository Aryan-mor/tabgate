import { mkdirSync } from "node:fs";
import path from "node:path";
import { createAccountsFile, type AccountsFile } from "@packages/bridge/accounts-file";
import {
  createUsedUpAccounts,
  createUsedUpFile,
  type UsedUpAccounts,
} from "@packages/bridge/accounts/used-up-accounts";
import { openApiLink, type ApiLink } from "@packages/bridge/api/api-link";
import { createAppBook, type AppBook } from "@packages/bridge/api/apps/app-book";
import { createAppFile } from "@packages/bridge/api/apps/app-file";
import { loadMasterKey } from "@packages/bridge/api/apps/app-key";
import {
  createConnectRequests,
  type ConnectRequests,
} from "@packages/bridge/api/connect/connect-requests";
import { createConversationFile } from "@packages/bridge/api/conversation-file";
import { createFlowProjectFile } from "@packages/bridge/api/flow-project-file";
import { createProjectFile } from "@packages/bridge/api/projects/project-book";
import { createVideoBudget, type VideoBudget } from "@packages/bridge/api/video-budget";
import { createVideoStore } from "@packages/bridge/api/video-store";
import { createChromeJobs, type ChromeJobs } from "@packages/bridge/extension-link/chrome-jobs";
import {
  openExtensionLink,
  type ExtensionLink,
} from "@packages/bridge/extension-link/extension-link";
import type { PairingStore } from "@packages/bridge/extension-link/pairing";
import { portProblem } from "@packages/bridge/port-problem";
import {
  createRecipeBook,
  createRecipeFile,
  type RecipeBook,
} from "@packages/bridge/recipes/recipe-book";
import type { TokenStore } from "@packages/bridge/token";
import { createWarningFile } from "@packages/bridge/warnings/warning-file";
import { createWarningLock, type WarningLock } from "@packages/bridge/warnings/warning-lock";
import { randomHex } from "@packages/protocol/proof";
import type { RecipeEvent } from "@packages/protocol/recipes";
import manifest from "../package.json" with { type: "json" };
import type { Autostart } from "./autostart/autostart";
import type { Report } from "./console/report";
import { serveControl, type ControlServer } from "./control/control-server";
import type { OpenPage } from "./control/open-page";
import type { Updates } from "./update/updates";
import { createVideoLimit, type VideoLimit } from "./videos/video-limit";

export const HOST_NAME = "tabgate";

export interface BridgeOptions {
  apiPort: number;
  autostart: Autostart;
  controlPort: number;
  /** Where the commands of this user find the token of the control API. */
  controlStore: TokenStore;
  extensionFolder?: string | undefined;
  extensionPort: number;
  /** Where everything but the secrets is kept. */
  folder: string;
  /** The warnings of an older StoryPilot, taken over at the first start. */
  legacyWarningsFile?: string | undefined;
  /** Keeps the key from which the keys of connected apps are made. */
  masterKeyStore: TokenStore;
  openPage: OpenPage;
  /** Where the built control page is. */
  pageFolder: string;
  pairingStore: PairingStore;
  report?: Report | undefined;
  /** Ends the program, when the person asks for it on the page or with a command. */
  shutdown: () => void;
  tokenStore: TokenStore;
  updates: Updates;
}

export interface Bridge {
  accounts: AccountsFile;
  api: ApiLink;
  apps: AppBook;
  /** Keeps the keys, so that programs and the extension still fit after the next start. */
  close: () => Promise<void>;
  /** Where a person allows or denies a program that asks to connect. */
  connectRequests: ConnectRequests;
  control: ControlServer;
  extension: ExtensionLink;
  recipes: RecipeBook;
  /** The accounts that reached their usage limit of Flow. */
  usedUp: UsedUpAccounts;
  videos: { budget: VideoBudget; limit: VideoLimit };
  warnings: WarningLock;
}

/** An older StoryPilot listens for its extension on the same port, so it is named. */
const extensionProblem = (problem: string, port: number): string => {
  const taken = portProblem(Object.assign(new Error(), { code: "EADDRINUSE" }), port, HOST_NAME);
  return problem === taken.message
    ? `Port ${port} is taken. Close an older StoryPilot or another tabgate.`
    : problem;
};

const openExtension = async (
  { extensionPort, pairingStore, report }: BridgeOptions,
  onConnected: ChromeJobs["onConnected"],
  onRecipeEvent: (event: RecipeEvent) => void,
  onReady: () => void,
): Promise<ExtensionLink> => {
  const extension = await openExtensionLink({
    hostName: HOST_NAME,
    onConnected,
    onRecipeEvent,
    onStatus: (next) => {
      report?.extension(next);
      if (next.state === "connected") {
        onReady();
      }
    },
    port: extensionPort,
    store: pairingStore,
    version: manifest.version,
  });
  const status = extension.status();
  if (status.state === "unavailable") {
    throw new Error(extensionProblem(status.problem, extensionPort));
  }
  return extension;
};

const turnOn = async (api: ApiLink): Promise<void> => {
  const door = api.status().state === "on" ? api.status() : await api.turnOn();
  if (door.state === "unavailable") {
    await api.close();
    throw new Error(door.problem);
  }
};

/** Opens the control page server, and only then tells the commands its token. */
const openControl = async (
  options: BridgeOptions,
  parts: Pick<
    Bridge,
    | "accounts"
    | "api"
    | "apps"
    | "connectRequests"
    | "extension"
    | "recipes"
    | "usedUp"
    | "videos"
    | "warnings"
  >,
): Promise<ControlServer> => {
  const { autostart, controlPort, controlStore, extensionFolder, shutdown, updates } = options;
  const cliToken = randomHex();
  const control = await serveControl({
    cliToken,
    controlled: {
      ...parts,
      autostart,
      extensionFolder,
      shutdown,
      updates,
      version: manifest.version,
    },
    openPage: options.openPage,
    pageFolder: options.pageFolder,
    port: controlPort,
  });
  try {
    await controlStore.write(cliToken);
  } catch (error) {
    await control.close();
    throw error;
  }
  return control;
};

/** Starts the doors for the extension, for programs and for the person. Rejects when one cannot. */
export const openBridge = async (options: BridgeOptions): Promise<Bridge> => {
  const { apiPort, folder, masterKeyStore, report, tokenStore } = options;
  mkdirSync(folder, { recursive: true });
  const file = (name: string): string => path.join(folder, name);
  const accounts = createAccountsFile(
    file("google-accounts.json"),
    'The list of Google accounts cannot be read. Type "accounts" with the addresses to save it again.',
  );
  const warningFile = createWarningFile(file("warnings.json"), {
    importFrom: options.legacyWarningsFile,
  });
  const warnings: WarningLock = createWarningLock(warningFile, () => {
    report?.warnings(warnings);
  });
  let syncRecipes = (): void => undefined;
  const recipes = createRecipeBook(createRecipeFile(file("learned-recipes.json")), () => {
    syncRecipes();
  });
  const handleRecipeEvent = (event: RecipeEvent): void => {
    if (event.type === "recipeRecord") {
      recipes.record(event.recipe);
    } else {
      recipes.recordOutcome(event.id, event.ok);
    }
  };
  const usedUp = createUsedUpAccounts(createUsedUpFile(file("used-up-accounts.json")));
  const chrome = createChromeJobs(
    accounts.read,
    warnings,
    () => "click Unlock on tabgate's control page",
    usedUp,
  );

  // Before the API, so that a second tabgate stops here and makes no key.
  const extension = await openExtension(options, chrome.onConnected, handleRecipeEvent, () => {
    // Skip empty initial sync so an older extension worker can stay connected until reloaded.
    if (recipes.count() > 0) {
      extension.sendRecipes(recipes.list());
    }
  });
  syncRecipes = () => {
    extension.sendRecipes(recipes.list());
  };

  // Set once the API and the control page are open. No request can arrive before that.
  let showActivity = (): void => undefined;
  let showConnectPage = (): void => undefined;
  let api: ApiLink | undefined;
  const limit = createVideoLimit(file("videos.json"));
  const videos = { budget: createVideoBudget(limit.read), limit };
  try {
    const masterKey = await loadMasterKey(masterKeyStore);
    const apps = createAppBook(masterKey, createAppFile(file("apps.json")));
    const connectRequests = createConnectRequests(Date.now, (request) => {
      report?.connect(request);
      showConnectPage();
    });
    const opened = await openApiLink({
      apps,
      connectRequests,
      conversations: createConversationFile(file("api-conversations.json")),
      flowProject: createFlowProjectFile(file("api-flow-project.json")),
      projects: createProjectFile(file("projects.json")),
      host: {
        chromeState: () => extension.status().state,
        readAccounts: accounts.read,
        readUsedUp: usedUp.list,
        version: manifest.version,
        warnings,
      },
      hostName: HOST_NAME,
      jobs: chrome.api,
      onActivity: () => {
        showActivity();
      },
      port: apiPort,
      store: tokenStore,
      videos: { budget: videos.budget, store: createVideoStore(file("videos")) },
    });
    api = opened;
    await turnOn(opened);
    showActivity = () => {
      report?.activity(opened.activity());
    };
    const parts = {
      accounts,
      api: opened,
      apps,
      connectRequests,
      extension,
      recipes,
      usedUp,
      videos,
      warnings,
    };
    const control = await openControl(options, parts);
    showConnectPage = () => {
      // Without a browser the person still has the commands.
      control.showPage(false).catch(() => undefined);
    };
    return {
      ...parts,
      close: async () => {
        // Before the connection, so that the orders to stop still reach the extension.
        await opened.close();
        extension.close();
        // Last, so that a command that waits for the end sees it only when the ports are free.
        await control.close();
      },
      control,
    };
  } catch (error) {
    await api?.close();
    extension.close();
    throw error;
  }
};
