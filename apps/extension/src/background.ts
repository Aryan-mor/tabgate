import "./zod-setup";
import { z } from "zod";
import { APP_URL } from "@packages/protocol/address";
import { learnedRecipeSchema, type LearnedRecipe } from "@packages/protocol/recipes";
import { connectDesks } from "./desk/connect-desks";
import { clickInTab, holdDebugger, pressKeyInTab, releaseDebugger } from "./flow/debugger-click";
import {
  debuggerRequestSchema,
  type ClickResult,
  type DebuggerRequest,
} from "./flow/flow-messages";
import { createAppLink } from "./link/app-link";
import { LINK_STATE_KEY } from "./link/link-state";
import { popupMessageSchema } from "./link/popup-messages";
import { protectSecret, readSecret, removeSecret, writeSecret } from "./link/secret-store";
import { createVersionReloader } from "./link/version-reload";
import { recipePageRequestSchema } from "./recipes/recipe-messages";

const RECONNECT_ALARM = "reconnect";
/** The shortest period Chrome allows. */
const RECONNECT_MINUTES = 0.5;
const RECIPES_CACHE_KEY = "learnedRecipes";
const RELOAD_ATTEMPT_KEY = "reloadAttemptedVersion";

let cachedRecipes: LearnedRecipe[] = [];

const openSocket = (): Promise<WebSocket> =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(APP_URL);
    socket.addEventListener("open", () => {
      resolve(socket);
    });
    socket.addEventListener("error", () => {
      reject(new Error("The program is not running."));
    });
  });

const handleBridgeVersion = createVersionReloader({
  currentVersion: chrome.runtime.getManifest().version,
  reload: () => {
    chrome.runtime.reload();
  },
  store: {
    read: async () => {
      const saved = await chrome.storage.local.get(RELOAD_ATTEMPT_KEY);
      return typeof saved[RELOAD_ATTEMPT_KEY] === "string" ? saved[RELOAD_ATTEMPT_KEY] : undefined;
    },
    remove: () => chrome.storage.local.remove(RELOAD_ATTEMPT_KEY),
    write: (version) => chrome.storage.local.set({ [RELOAD_ATTEMPT_KEY]: version }),
  },
});

const link = createAppLink({
  onBridgeVersion: handleBridgeVersion,
  onConnected: connectDesks,
  onRecipes: (recipes) => {
    cachedRecipes = recipes;
    void chrome.storage.session.set({ [RECIPES_CACHE_KEY]: recipes });
  },
  onState: (state) => {
    void chrome.storage.session.set({ [LINK_STATE_KEY]: state });
  },
  openSocket,
  store: { read: readSecret, remove: removeSecret, write: writeSecret },
});

const readCachedRecipes = async (): Promise<LearnedRecipe[]> => {
  if (cachedRecipes.length > 0) {
    return cachedRecipes;
  }
  const saved = await chrome.storage.session.get(RECIPES_CACHE_KEY);
  const parsed = z.array(learnedRecipeSchema).safeParse(saved[RECIPES_CACHE_KEY]);
  if (parsed.success) {
    cachedRecipes = parsed.data;
  }
  return cachedRecipes;
};

const connect = (): void => {
  void link.connect();
};

const doForPage = (tabId: number, request: DebuggerRequest): Promise<void> => {
  switch (request.type) {
    case "clickAt": {
      return clickInTab(tabId, request.x, request.y);
    }
    case "holdDebugger": {
      return holdDebugger(tabId);
    }
    case "pressKey": {
      return pressKeyInTab(tabId, request.key, request.modifiers);
    }
    case "releaseDebugger": {
      return releaseDebugger(tabId);
    }
  }
};

// Chrome starts the worker for these events only when they are registered right away.
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onMessage.addListener((rawMessage: unknown, sender, sendResponse) => {
  const request = debuggerRequestSchema.safeParse(rawMessage);
  if (request.success) {
    const tabId = sender.tab?.id;
    if (tabId === undefined) {
      sendResponse({ ok: false } satisfies ClickResult);
      return false;
    }
    doForPage(tabId, request.data)
      .then(() => {
        sendResponse({ ok: true } satisfies ClickResult);
      })
      .catch((error: unknown) => {
        const text = error instanceof Error ? error.message : String(error);
        sendResponse({ error: text, ok: false } satisfies ClickResult);
      });
    return true;
  }
  const recipeRequest = recipePageRequestSchema.safeParse(rawMessage);
  if (recipeRequest.success) {
    if (recipeRequest.data.type === "getRecipes") {
      const { goal, pageState, site } = recipeRequest.data;
      void readCachedRecipes().then((list) => {
        sendResponse({
          recipes: list.filter(
            (recipe) =>
              recipe.site === site && recipe.pageState === pageState && recipe.goal === goal,
          ),
        });
      });
      return true;
    }
    const event =
      recipeRequest.data.type === "recordRecipe"
        ? { recipe: recipeRequest.data.recipe, type: "recipeRecord" as const }
        : { id: recipeRequest.data.id, ok: recipeRequest.data.ok, type: "recipeOutcome" as const };
    sendResponse({ ok: link.sendRecipeEvent(event) });
    return false;
  }
  const message = popupMessageSchema.safeParse(rawMessage);
  if (!message.success) {
    return false;
  }
  const answer = message.data.type === "pair" ? link.pair(message.data.code) : link.connect();
  void answer.then(sendResponse);
  return true;
});

void protectSecret();
void chrome.alarms.create(RECONNECT_ALARM, { periodInMinutes: RECONNECT_MINUTES });
connect();
