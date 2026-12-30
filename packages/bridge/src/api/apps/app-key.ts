import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { randomHex } from "@packages/protocol/proof";
import type { TokenStore } from "../../token";

const APP_KEY = /^tg_([0-9a-f]{16})_[0-9a-f]{64}$/;

export const createAppId = (): string => randomBytes(8).toString("hex");

/** The key of one app. Only its id is saved, because the master key makes the same one again. */
export const appKey = (masterKey: string, appId: string): string => {
  const mac = createHmac("sha256", Buffer.from(masterKey, "hex")).update(`app:${appId}`);
  return `tg_${appId}_${mac.digest("hex")}`;
};

/** The app that a key claims to be of. It says nothing about whether the key is right. */
export const claimedAppId = (key: string): string | undefined => APP_KEY.exec(key)?.[1];

/** Takes the same time for every wrong key of the same length. */
export const isSameKey = (given: string, expected: string): boolean => {
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** The saved master key, or a new one that is saved. */
export const loadMasterKey = async (store: TokenStore): Promise<string> => {
  const saved = await store.read();
  if (saved) {
    return saved;
  }
  const created = randomHex();
  await store.write(created);
  return created;
};
