import { describe, expect, it } from "vitest";
import { appNameSchema, createAppBook, findCaller, SETUP_APP_ID, type App } from "./app-book";
import { appKey } from "./app-key";

const MASTER = "a".repeat(64);
const SETUP = "0".repeat(32);

const memoryStore = () => {
  let saved: readonly App[] = [];
  return {
    read: () => saved,
    write: (apps: readonly App[]) => {
      saved = apps;
    },
  };
};

describe("app book", () => {
  it("knows an app by its key, also after a restart, until it is removed", () => {
    const store = memoryStore();
    const { app, key } = createAppBook(MASTER, store).add("Test app", []);
    const book = createAppBook(MASTER, store);
    expect(book.find(key)).toEqual(app);
    expect(book.keyOf(app.id)).toBe(key);
    expect(JSON.stringify(store.read())).not.toContain(key);
    expect(book.remove(app.id)).toBe(true);
    expect(book.remove(app.id)).toBe(false);
    expect(book.find(key)).toBeUndefined();
    expect(book.keyOf(app.id)).toBeUndefined();
    expect(store.read()).toEqual([]);
  });

  it("refuses a key with a wrong signature or for an app it does not have", () => {
    const book = createAppBook(MASTER);
    const { app } = book.add("Test app", []);
    expect(book.find(appKey("b".repeat(64), app.id))).toBeUndefined();
    expect(book.find(appKey(MASTER, "0".repeat(16)))).toBeUndefined();
  });

  it("tells who sent a request", () => {
    const book = createAppBook(MASTER);
    const { app, key } = book.add("Test app", []);
    expect(findCaller(`Bearer ${SETUP}`, SETUP, book)?.appId).toBe(SETUP_APP_ID);
    expect(findCaller(`Bearer ${key}`, SETUP, book)).toEqual({
      appId: app.id,
      name: "Test app",
      permissions: [],
    });
    for (const header of [undefined, "", key, "Bearer wrong", `Basic ${key}`]) {
      expect(findCaller(header, SETUP, book)).toBeUndefined();
    }
  });

  it("takes only short plain names", () => {
    expect(appNameSchema.parse("  StoryPilot  ")).toBe("StoryPilot");
    for (const name of ["", "   ", "a".repeat(41), "two\nlines", "left‮right"]) {
      expect(appNameSchema.safeParse(name).success).toBe(false);
    }
  });
});
