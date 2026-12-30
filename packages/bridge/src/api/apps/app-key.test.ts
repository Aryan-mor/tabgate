import { describe, expect, it } from "vitest";
import type { TokenStore } from "../../token";
import { appKey, claimedAppId, createAppId, isSameKey, loadMasterKey } from "./app-key";

const MASTER = "a".repeat(64);

describe("app key", () => {
  it("is made of the id and a signature of the master key", () => {
    const id = createAppId();
    const key = appKey(MASTER, id);
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(key).toMatch(new RegExp(`^tg_${id}_[0-9a-f]{64}$`));
    expect(appKey(MASTER, id)).toBe(key);
    expect(appKey("b".repeat(64), id)).not.toBe(key);
    expect(claimedAppId(key)).toBe(id);
    expect(claimedAppId("something else")).toBeUndefined();
  });

  it("is compared as a whole", () => {
    expect(isSameKey("abc", "abc")).toBe(true);
    expect(isSameKey("abd", "abc")).toBe(false);
    expect(isSameKey("ab", "abc")).toBe(false);
  });

  it("saves the master key once", async () => {
    let saved: string | undefined;
    const store: TokenStore = {
      read: () => Promise.resolve(saved),
      remove: () => Promise.resolve(),
      write: (value) => {
        saved = value;
        return Promise.resolve();
      },
    };
    const first = await loadMasterKey(store);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await loadMasterKey(store)).toBe(first);
  });
});
