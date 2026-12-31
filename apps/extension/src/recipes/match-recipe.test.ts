import { describe, expect, it } from "vitest";
import type { LearnedRecipe } from "@packages/protocol/recipes";
import { findRecipeMatches, MIN_ELEMENT_MATCH_SCORE, scoreElementMatch } from "./match-recipe";

class FakeNode {
  ariaDisabled: string | null = null;
  ariaLabel: string | null;
  attributes: { name: string; value: string }[];
  disabled: boolean;
  parentElement: FakeNode | null = null;
  tagName: string;
  textContent: string;
  title: string;
  private attrMap: Map<string, string>;
  private rect: { height: number; left: number; top: number; width: number };

  constructor(options: {
    ariaLabel?: string;
    attrs?: Record<string, string>;
    disabled?: boolean;
    rect?: { height: number; left: number; top: number; width: number };
    tagName?: string;
    text?: string;
    title?: string;
  }) {
    this.tagName = (options.tagName ?? "button").toUpperCase();
    this.ariaLabel = options.ariaLabel ?? options.attrs?.["aria-label"] ?? null;
    this.title = options.title ?? "";
    this.textContent = options.text ?? "";
    this.disabled = options.disabled ?? false;
    this.rect = options.rect ?? { height: 40, left: 600, top: 200, width: 40 };
    const attrs = {
      ...(options.attrs ?? {}),
      ...(options.ariaLabel ? { "aria-label": options.ariaLabel } : {}),
    };
    this.attrMap = new Map(Object.entries(attrs));
    this.attributes = Object.entries(attrs).map(([name, value]) => ({ name, value }));
  }

  closest(): null {
    return null;
  }

  contains(other: unknown): boolean {
    return other === this;
  }

  getAttribute(name: string): string | null {
    return this.attrMap.get(name) ?? null;
  }

  getBoundingClientRect(): DOMRect {
    const { height, left, top, width } = this.rect;
    return {
      bottom: top + height,
      height,
      left,
      right: left + width,
      top,
      width,
      x: left,
      y: top,
    } as DOMRect;
  }
}

const makeRecipe = (overrides: Partial<LearnedRecipe> = {}): LearnedRecipe => ({
  consecutiveFailures: 0,
  createdAt: 1000,
  element: {
    ariaLabel: "Send prompt",
    dataAttrs: { "data-testid": "flow-submit" },
    tag: "button",
    text: "arrow_forward",
  },
  failures: 0,
  goal: "flow_generate",
  id: "recipe-1",
  pageState: "overlay",
  score: 20,
  site: "flow",
  successes: 2,
  updatedAt: 2000,
  ...overrides,
});

const rootOf = (nodes: FakeNode[]): ParentNode =>
  ({
    querySelectorAll: () => nodes,
  }) as unknown as ParentNode;

describe("recipe matching and scoring", () => {
  it("scores matching attributes high and rejects bare tag-only matches", () => {
    const saved = makeRecipe().element;
    expect(scoreElementMatch(saved, { tag: "button" })).toBeLessThan(MIN_ELEMENT_MATCH_SCORE);
    expect(scoreElementMatch(saved, saved)).toBeGreaterThan(MIN_ELEMENT_MATCH_SCORE);
  });

  it("picks the best-matching enabled visible element for the exact site, pageState, and goal", () => {
    const wrongState = makeRecipe({
      element: { ariaLabel: "Wrong state", tag: "button" },
      id: "wrong-state",
      pageState: "default",
    });
    const bestRecipe = makeRecipe({ id: "best", successes: 4 });
    const weaker = new FakeNode({ ariaLabel: "Other action", text: "Help" });
    const hidden = new FakeNode({
      ariaLabel: "Send prompt",
      attrs: { "data-testid": "flow-submit" },
      rect: { height: 0, left: 0, top: 0, width: 0 },
      text: "arrow_forward",
    });
    const disabled = new FakeNode({
      ariaLabel: "Send prompt",
      attrs: { "data-testid": "flow-submit" },
      disabled: true,
      text: "arrow_forward",
    });
    const target = new FakeNode({
      ariaLabel: "Send prompt",
      attrs: { "data-testid": "flow-submit" },
      text: "arrow_forward",
    });

    const matches = findRecipeMatches(
      [wrongState, bestRecipe],
      { goal: "flow_generate", pageState: "overlay", site: "flow" },
      rootOf([weaker, hidden, disabled, target]),
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.element).toBe(target);
    expect(matches[0]?.recipe.id).toBe("best");
  });

  it("ranks more reliable recipes ahead of failing ones for the same score", () => {
    const reliable = makeRecipe({ consecutiveFailures: 0, id: "good", successes: 5 });
    const flaky = makeRecipe({ consecutiveFailures: 2, id: "flaky", successes: 1 });
    const target = new FakeNode({
      ariaLabel: "Send prompt",
      attrs: { "data-testid": "flow-submit" },
      text: "arrow_forward",
    });

    const matches = findRecipeMatches(
      [flaky, reliable],
      { goal: "flow_generate", pageState: "overlay", site: "flow" },
      rootOf([target]),
    );
    expect(matches[0]?.recipe.id).toBe("good");
  });
});
