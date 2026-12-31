import { describe, expect, it } from "vitest";
import { buildRecipeElement, findInteractiveTarget } from "./build-recipe";

interface FakeOptions {
  attrs?: Record<string, string>;
  classes?: string[];
  parent?: FakeEl | null;
  rect?: { height: number; left: number; top: number; width: number };
  tagName: string;
  textContent?: string;
}

class FakeEl {
  ariaLabel: string | null;
  attributes: { name: string; value: string }[];
  classList: { contains: (name: string) => boolean };
  parentElement: FakeEl | null;
  tagName: string;
  textContent: string;
  title: string;
  private attrMap: Map<string, string>;
  private rect: { height: number; left: number; top: number; width: number };

  constructor({
    attrs = {},
    classes = [],
    parent = null,
    rect = { height: 40, left: 0, top: 0, width: 40 },
    tagName,
    textContent = "",
  }: FakeOptions) {
    this.tagName = tagName.toUpperCase();
    this.textContent = textContent;
    this.parentElement = parent;
    this.rect = rect;
    this.attrMap = new Map(Object.entries(attrs));
    this.attributes = Object.entries(attrs).map(([name, value]) => ({ name, value }));
    this.ariaLabel = attrs["aria-label"] ?? null;
    this.title = attrs.title ?? "";
    this.classList = { contains: (name: string) => classes.includes(name) };
  }

  closest(selector: string): FakeEl | null {
    const parts = selector.split(",").map((part) => part.trim());
    const walk = (node: FakeEl | null): FakeEl | null => {
      if (!node) {
        return null;
      }
      if (parts.some((part) => node.matches(part))) {
        return node;
      }
      return walk(node.parentElement);
    };
    return walk(this);
  }

  contains(other: unknown): boolean {
    let current = other instanceof FakeEl ? other : null;
    while (current) {
      if (current === this) {
        return true;
      }
      current = current.parentElement;
    }
    return false;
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

  matches(selector: string): boolean {
    const tag = this.tagName.toLowerCase();
    if (selector === tag) {
      return true;
    }
    if (selector === '[role="dialog"]') {
      return this.getAttribute("role") === "dialog";
    }
    if (selector === '[role="button"]') {
      return this.getAttribute("role") === "button";
    }
    if (selector === ".cdk-overlay-pane") {
      return this.classList.contains("cdk-overlay-pane");
    }
    return false;
  }
}

describe("buildRecipeElement", () => {
  it("captures identifying traits, stable data attrs, landmarks, and prompt offset", () => {
    const dialog = new FakeEl({
      attrs: { role: "dialog" },
      classes: ["cdk-overlay-pane"],
      tagName: "div",
    });
    const prompt = new FakeEl({
      attrs: { contenteditable: "true", role: "textbox" },
      parent: dialog,
      rect: { height: 200, left: 100, top: 100, width: 500 },
      tagName: "div",
      textContent: "Secret user prompt text that must never be stored",
    });
    const button = new FakeEl({
      attrs: {
        "aria-label": "Create image",
        "data-icon": "arrow_forward",
        "data-random-id": "123e4567-e89b-12d3-a456-426614174000",
        "data-testid": "generate-action",
        "data-ts": "1798617720123",
        role: "button",
        title: "Generate",
        type: "submit",
      },
      parent: dialog,
      rect: { height: 40, left: 620, top: 180, width: 40 },
      tagName: "button",
      textContent: "arrow_forward",
    });

    const built = buildRecipeElement(button as unknown as HTMLElement, {
      overlaySelector: '[role="dialog"], .cdk-overlay-pane',
      promptBox: prompt as unknown as HTMLElement,
    });

    expect(built).toEqual({
      ariaLabel: "Create image",
      dataAttrs: {
        "data-icon": "arrow_forward",
        "data-testid": "generate-action",
      },
      inOverlay: true,
      landmarks: ["role:dialog"],
      relativeToPrompt: {
        containerSame: true,
        dx: 290,
        dy: 0,
        side: "right",
      },
      role: "button",
      tag: "button",
      text: "arrow_forward",
      title: "Generate",
      type: "submit",
    });
  });

  it("never stores text from inputs or textboxes and omits overly long text", () => {
    const textbox = new FakeEl({
      attrs: { "aria-label": "Ask Gemini", contenteditable: "true", role: "textbox" },
      tagName: "div",
      textContent: "Confidential prompt contents",
    });
    const builtBox = buildRecipeElement(textbox as unknown as HTMLElement);
    expect(builtBox.text).toBeUndefined();
    expect(builtBox.ariaLabel).toBe("Ask Gemini");

    const verbose = new FakeEl({
      tagName: "button",
      textContent: "x".repeat(80),
    });
    expect(buildRecipeElement(verbose as unknown as HTMLElement).text).toBeUndefined();
  });

  it("walks up from nested icons to the enclosing button and ignores the tabgate banner", () => {
    const button = new FakeEl({ tagName: "button" });
    const icon = new FakeEl({ parent: button, tagName: "span" });
    expect(findInteractiveTarget(icon as unknown as EventTarget)).toBe(button);

    const banner = new FakeEl({ tagName: "tabgate-banner" });
    const stopButton = new FakeEl({ parent: banner, tagName: "button" });
    expect(findInteractiveTarget(stopButton as unknown as EventTarget)).toBeUndefined();
  });
});
