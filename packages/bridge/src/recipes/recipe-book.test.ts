import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_BYTES } from "@packages/protocol/limits";
import {
  MAX_CONSECUTIVE_FAILURES,
  MAX_RECIPES_PER_BUCKET,
  MAX_TOTAL_RECIPES,
  type RecipeIdentity,
} from "@packages/protocol/recipes";
import { createMemoryRecipeStore, createRecipeBook, createRecipeFile } from "./recipe-book";

const makeIdentity = (overrides: Partial<RecipeIdentity> = {}): RecipeIdentity => ({
  element: {
    ariaLabel: "Send prompt",
    dataAttrs: { "data-testid": "send-btn" },
    inOverlay: true,
    landmarks: ["role:dialog"],
    relativeToPrompt: { containerSame: true, dx: 200, dy: 90, side: "right" },
    role: "button",
    tag: "button",
    text: "arrow_forward",
    type: "button",
  },
  goal: "flow_generate",
  pageState: "overlay",
  site: "flow",
  ...overrides,
});

describe("recipe book", () => {
  it("records a recipe, raises its score on repeat, and resets consecutive failures", () => {
    let tick = 1000;
    const book = createRecipeBook(createMemoryRecipeStore(), undefined, () => {
      tick += 100;
      return tick;
    });
    const identity = makeIdentity();
    const first = book.record(identity);
    expect(first.successes).toBe(1);
    expect(first.consecutiveFailures).toBe(0);
    expect(book.count()).toBe(1);

    expect(book.recordOutcome(first.id, false)).toBe("updated");
    expect(book.list()[0]?.consecutiveFailures).toBe(1);

    const repeated = book.record(identity);
    expect(repeated.id).toBe(first.id);
    expect(repeated.successes).toBe(2);
    expect(repeated.consecutiveFailures).toBe(0);
    expect(repeated.score).toBeGreaterThan(first.score);
  });

  it("drops a recipe after 3 consecutive failures", () => {
    const book = createRecipeBook();
    const saved = book.record(makeIdentity());

    expect(book.recordOutcome(saved.id, false)).toBe("updated");
    expect(book.recordOutcome(saved.id, false)).toBe("updated");
    expect(book.count()).toBe(1);

    // A success resets the consecutive streak.
    expect(book.recordOutcome(saved.id, true)).toBe("updated");
    expect(book.list()[0]?.consecutiveFailures).toBe(0);

    expect(book.recordOutcome(saved.id, false)).toBe("updated");
    expect(book.recordOutcome(saved.id, false)).toBe("updated");
    expect(book.recordOutcome(saved.id, false)).toBe("dropped");
    expect(book.count()).toBe(0);
    expect(book.recordOutcome(saved.id, false)).toBe("missing");
  });

  it("persists to JSON file, clears cleanly, and ignores corrupt files", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tabgate-recipes-"));
    try {
      const file = path.join(dir, "learned-recipes.json");
      let changes = 0;
      const first = createRecipeBook(createRecipeFile(file), () => {
        changes += 1;
      });
      const saved = first.record(makeIdentity());
      expect(changes).toBe(1);

      const reloaded = createRecipeBook(createRecipeFile(file));
      expect(reloaded.list()).toEqual([saved]);
      expect(reloaded.clear()).toBe(1);
      expect(reloaded.count()).toBe(0);
      expect(reloaded.clear()).toBe(0);

      writeFileSync(file, "{not json");
      expect(createRecipeBook(createRecipeFile(file)).count()).toBe(0);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  it("drops already-expired recipes on load and enforces bucket limits", () => {
    const store = createMemoryRecipeStore();
    const book = createRecipeBook(store);
    for (let index = 0; index < MAX_RECIPES_PER_BUCKET + 4; index += 1) {
      book.record(
        makeIdentity({
          element: { ariaLabel: `Button ${index}`, tag: "button" },
        }),
      );
    }
    expect(book.count()).toBe(MAX_RECIPES_PER_BUCKET);

    const saved = book.list();
    const first = saved[0];
    expect(first).toBeDefined();
    if (!first) {
      return;
    }
    store.write([{ ...first, consecutiveFailures: MAX_CONSECUTIVE_FAILURES }, ...saved.slice(1)]);
    expect(createRecipeBook(store).count()).toBe(MAX_RECIPES_PER_BUCKET - 1);
  });

  it("keeps max-sized sync payloads comfortably under MAX_MESSAGE_BYTES", () => {
    const recipes = Array.from({ length: MAX_TOTAL_RECIPES }, (_, index) => ({
      consecutiveFailures: 0,
      createdAt: 1_700_000_000_000,
      element: {
        ariaLabel: "A".repeat(60),
        dataAttrs: {
          "data-a": "B".repeat(60),
          "data-b": "C".repeat(60),
          "data-c": "D".repeat(60),
          "data-d": "E".repeat(60),
          "data-e": "F".repeat(60),
          "data-f": "G".repeat(60),
        },
        inOverlay: true,
        landmarks: ["role:dialog", "cdk-overlay-pane", "section"],
        relativeToPrompt: { containerSame: true, dx: 250, dy: 120, side: "right" as const },
        role: "button",
        tag: "button",
        text: "H".repeat(60),
        title: "I".repeat(60),
        type: "submit",
      },
      failures: 0,
      goal: "flow_generate" as const,
      id: `${index}`.padStart(24, "0"),
      pageState: "overlay" as const,
      score: 100,
      site: "flow" as const,
      successes: 5,
      updatedAt: 1_700_000_000_000,
    }));
    const bytes = Buffer.byteLength(JSON.stringify({ recipes, type: "recipesSync" }), "utf8");
    expect(bytes).toBeLessThan(MAX_MESSAGE_BYTES);
  });
});
