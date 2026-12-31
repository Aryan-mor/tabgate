import {
  autostartSchema,
  errorAnswerSchema,
  pairAnswerSchema,
  setupAnswerSchema,
  type AutostartState,
} from "@packages/control-api/requests";
import { viewSchema, type ControlView } from "@packages/control-api/view";

/** The page can no longer control the program, for example after a restart of it. */
export class SessionEndedError extends Error {}

type Method = "DELETE" | "GET" | "POST" | "PUT";

export interface ControlApi {
  allow: (code: string) => Promise<void>;
  checkForUpdates: () => Promise<void>;
  clearRecipes: () => Promise<void>;
  deny: (code: string) => Promise<void>;
  dismissExtensionNotice: () => Promise<void>;
  install: () => Promise<void>;
  newKey: () => Promise<void>;
  pair: () => Promise<string>;
  readAutostart: () => Promise<AutostartState>;
  readSetup: () => Promise<string>;
  readView: () => Promise<ControlView>;
  removeApp: (id: string) => Promise<void>;
  saveAccounts: (accounts: readonly string[]) => Promise<void>;
  setAutomaticUpdates: (checkAutomatically: boolean) => Promise<void>;
  setAutostart: (isOn: boolean) => Promise<AutostartState>;
  shutdown: () => Promise<void>;
  stopRequest: () => Promise<void>;
  unlock: (site: string, warningId: string) => Promise<void>;
  unpair: () => Promise<void>;
}

export const createControlApi = (token: string, fetcher: typeof fetch = fetch): ControlApi => {
  const call = async (method: Method, path: string, body?: unknown): Promise<unknown> => {
    const response = await fetcher(path, {
      headers: { authorization: `Bearer ${token}` },
      method,
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (response.status === 401) {
      throw new SessionEndedError("This page no longer controls tabgate.");
    }
    const answer: unknown = await response.json();
    if (!response.ok) {
      const failure = errorAnswerSchema.safeParse(answer);
      throw new Error(failure.success ? failure.data.error.message : "tabgate refused this.");
    }
    return answer;
  };

  const run = async (method: Method, path: string, body?: unknown): Promise<void> => {
    await call(method, path, body);
  };

  return {
    allow: (code) => run("POST", "/control/connect/allow", { code }),
    checkForUpdates: () => run("POST", "/control/update/check"),
    clearRecipes: () => run("DELETE", "/control/recipes"),
    deny: (code) => run("POST", "/control/connect/deny", { code }),
    dismissExtensionNotice: () => run("POST", "/control/update/dismiss-extension-notice"),
    install: () => run("POST", "/control/update/install"),
    newKey: () => run("POST", "/control/key"),
    pair: async () => pairAnswerSchema.parse(await call("POST", "/control/pair")).code,
    readAutostart: async () => autostartSchema.parse(await call("GET", "/control/autostart")).state,
    readSetup: async () => setupAnswerSchema.parse(await call("GET", "/control/setup")).text,
    readView: async () => viewSchema.parse(await call("GET", "/control/state")),
    removeApp: (id) => run("DELETE", `/control/apps/${encodeURIComponent(id)}`),
    saveAccounts: (accounts) => run("PUT", "/control/accounts", { accounts }),
    setAutomaticUpdates: (checkAutomatically) =>
      run("PUT", "/control/update/settings", { checkAutomatically }),
    setAutostart: async (isOn) =>
      autostartSchema.parse(await call("PUT", "/control/autostart", { isOn })).state,
    shutdown: () => run("POST", "/control/shutdown"),
    stopRequest: () => run("POST", "/control/stop"),
    unlock: (site, warningId) => run("POST", `/control/warnings/${site}/unlock`, { warningId }),
    unpair: () => run("POST", "/control/unpair"),
  };
};
