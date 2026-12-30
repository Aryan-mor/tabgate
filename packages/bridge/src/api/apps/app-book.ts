import { z } from "zod";
import { randomHex } from "@packages/protocol/proof";
import { isAuthorized } from "../../token";
import { now } from "../wire";
import { appKey, claimedAppId, createAppId, isSameKey } from "./app-key";

/** The app of the one key that exists without a connection, the one of the setup text. */
export const SETUP_APP_ID = "setup";
export const MAX_APP_NAME_LENGTH = 40;
/** None exists now. The API keeps the field, always empty. */
export const PERMISSIONS = [] as const;

const BEARER = "Bearer ";

export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

/** Plain text in one line: no control or formatting characters that could disguise it. */
export const appNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_APP_NAME_LENGTH)
  .regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u, "Use plain text in one line.");

/** A connected app. It holds no secret, and removing it revokes its key. */
export const appSchema = z.object({
  /** In seconds. */
  createdAt: z.number(),
  id: z.string(),
  name: appNameSchema,
  permissions: z.array(permissionSchema),
});
export type App = z.infer<typeof appSchema>;

/** Where the host keeps the connected apps. */
export interface AppStore {
  read: () => readonly App[];
  write: (apps: readonly App[]) => void;
}

/** Who sent a request. */
export interface Caller {
  appId: string;
  name: string;
  permissions: readonly Permission[];
}

export interface AppBook {
  /** Connects an app and makes its key. Throws when it cannot be saved. */
  add: (name: string, permissions: readonly Permission[]) => { app: App; key: string };
  /** The connected app that has this key. */
  find: (key: string) => App | undefined;
  keyOf: (appId: string) => string | undefined;
  list: () => readonly App[];
  /** Calls back with the id of each removed app. Returns how to stop that. */
  onRemove: (listener: (appId: string) => void) => () => void;
  /** False when there is no such app. */
  remove: (appId: string) => boolean;
}

export const createAppBook = (masterKey: string = randomHex(), store?: AppStore): AppBook => {
  let apps = [...(store?.read() ?? [])];
  const byId = (appId: string): App | undefined => apps.find(({ id }) => id === appId);
  const listeners = new Set<(appId: string) => void>();

  return {
    add: (name, permissions) => {
      const app = { createdAt: now(), id: createAppId(), name, permissions: [...permissions] };
      const next = [...apps, app];
      store?.write(next);
      apps = next;
      return { app, key: appKey(masterKey, app.id) };
    },
    find: (key) => {
      const app = byId(claimedAppId(key) ?? "");
      return app && isSameKey(key, appKey(masterKey, app.id)) ? app : undefined;
    },
    keyOf: (appId) => (byId(appId) ? appKey(masterKey, appId) : undefined),
    list: () => apps,
    onRemove: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    remove: (appId) => {
      if (!byId(appId)) {
        return false;
      }
      // Revoked at once, also when it cannot be saved.
      apps = apps.filter(({ id }) => id !== appId);
      for (const listener of listeners) {
        listener(appId);
      }
      store?.write(apps);
      return true;
    },
  };
};

/** Who an `Authorization` header stands for. Undefined for a missing or wrong key. */
export const findCaller = (
  authorization: string | undefined,
  setupToken: string,
  apps: AppBook,
): Caller | undefined => {
  if (isAuthorized(authorization, setupToken)) {
    return { appId: SETUP_APP_ID, name: SETUP_APP_ID, permissions: [] };
  }
  const app = authorization?.startsWith(BEARER)
    ? apps.find(authorization.slice(BEARER.length))
    : undefined;
  return app && { appId: app.id, name: app.name, permissions: app.permissions };
};
