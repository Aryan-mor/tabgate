import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activePromptBox,
  findGenerateCandidates,
  findRetryCandidates,
  hitPoint,
} from "./find-button";
import { SELECTORS } from "./selectors";

interface Rect {
  height: number;
  left: number;
  top: number;
  width: number;
}

const findClosest = (start: FakeElement | null, selector: string): FakeElement | null => {
  let current = start;
  while (current) {
    if (current.matches(selector)) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
};

const isContainedBy = (root: FakeElement, other: unknown): boolean => {
  if (!(other instanceof FakeElement)) {
    return false;
  }
  let current: FakeElement | null = other;
  while (current) {
    if (current === root) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
};

class FakeElement {
  ariaDisabled: string | null = null;
  ariaLabel: string | null = null;
  children: FakeElement[] = [];
  classes = new Set<string>();
  disabled = false;
  id = "";
  parentElement: FakeElement | null = null;
  rect: Rect;
  role: string | null = null;
  tagName: string;
  textContent = "";
  title = "";
  type = "button";

  constructor(
    tagName: string,
    rect: Rect = { height: 40, left: 100, top: 100, width: 40 },
    init: Partial<
      Pick<
        FakeElement,
        "ariaDisabled" | "ariaLabel" | "disabled" | "role" | "textContent" | "title" | "type"
      >
    > = {},
  ) {
    this.tagName = tagName.toUpperCase();
    this.rect = rect;
    Object.assign(this, init);
  }

  append(...nodes: FakeElement[]): this {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
    return this;
  }

  addClass(name: string): this {
    this.classes.add(name);
    return this;
  }

  closest(selector: string): FakeElement | null {
    return findClosest(this, selector);
  }

  contains(other: unknown): boolean {
    return isContainedBy(this, other);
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
    return selector
      .split(",")
      .map((part) => part.trim())
      .some((part) => this.matchesSingle(part));
  }

  private matchesSingle(selector: string): boolean {
    if (selector === "button") {
      return this.tagName === "BUTTON";
    }
    if (selector === ".cdk-overlay-pane") {
      return this.classes.has("cdk-overlay-pane");
    }
    if (selector === '[role="dialog"]') {
      return this.role === "dialog";
    }
    if (selector === SELECTORS.promptBox) {
      return this.role === "textbox";
    }
    const exactAria = /^button\[aria-label="([^"]+)"\]$/.exec(selector);
    if (exactAria) {
      return this.tagName === "BUTTON" && this.ariaLabel === exactAria[1];
    }
    const prefixAria = /^button\[aria-label\^="([^"]+)"\]$/.exec(selector);
    if (prefixAria?.[1] !== undefined) {
      return this.tagName === "BUTTON" && (this.ariaLabel?.startsWith(prefixAria[1]) ?? false);
    }
    return false;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (node: FakeElement): void => {
      for (const child of node.children) {
        if (child.matches(selector)) {
          found.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return found;
  }
}

const installDom = (
  body: FakeElement,
  elementFromPoint: (x: number, y: number) => FakeElement | null,
) => {
  vi.stubGlobal("HTMLButtonElement", FakeElement);
  vi.stubGlobal("window", { innerHeight: 1080, innerWidth: 1920 });
  vi.stubGlobal("document", {
    body,
    documentElement: body,
    elementFromPoint,
    querySelectorAll: (selector: string) => body.querySelectorAll(selector),
  });
};

describe("findGenerateCandidates and hitPoint", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("finds the single visible Start generation button in the normal composer", () => {
    const prompt = new FakeElement(
      "div",
      { height: 60, left: 400, top: 900, width: 800 },
      { role: "textbox" },
    );
    const generate = new FakeElement(
      "button",
      { height: 40, left: 1140, top: 910, width: 40 },
      { ariaLabel: "Start generation" },
    );
    const bar = new FakeElement("div", { height: 80, left: 380, top: 890, width: 840 }).append(
      prompt,
      generate,
    );
    const body = new FakeElement("body").append(bar);
    installDom(body, () => generate);

    expect(activePromptBox()).toBe(prompt);
    expect(findGenerateCandidates()).toEqual([generate]);
  });

  it("prefers the expanded overlay Start generation button over a hidden or covered normal one", () => {
    const normalPrompt = new FakeElement(
      "div",
      { height: 0, left: 0, top: 0, width: 0 },
      { role: "textbox" },
    );
    const normalBtn = new FakeElement(
      "button",
      { height: 40, left: 1140, top: 910, width: 40 },
      { ariaLabel: "Start generation" },
    );
    const normalBar = new FakeElement("div").append(normalPrompt, normalBtn);

    const expandedPrompt = new FakeElement(
      "div",
      { height: 400, left: 600, top: 500, width: 700 },
      { role: "textbox" },
    );
    const expandedBtn = new FakeElement(
      "button",
      { height: 44, left: 1240, top: 940, width: 44 },
      { ariaLabel: "Start generation" },
    );
    const overlay = new FakeElement("div", { height: 500, left: 580, top: 480, width: 740 })
      .addClass("cdk-overlay-pane")
      .append(expandedPrompt, expandedBtn);
    const body = new FakeElement("body").append(normalBar, overlay);

    installDom(body, (_x, y) => (y >= 940 ? expandedBtn : overlay));

    expect(activePromptBox()).toBe(expandedPrompt);
    expect(findGenerateCandidates()[0]).toBe(expandedBtn);
  });

  it("falls back to an expanded overlay arrow button and ignores X, +, settings and mute buttons", () => {
    const hiddenOld = new FakeElement(
      "button",
      { height: 0, left: 0, top: 0, width: 0 },
      { ariaLabel: "Start generation" },
    );
    const expandedPrompt = new FakeElement(
      "div",
      { height: 400, left: 600, top: 500, width: 700 },
      { role: "textbox" },
    );
    const closeBtn = new FakeElement("button", undefined, {
      ariaLabel: "Clear prompt",
      textContent: "close",
    });
    const addBtn = new FakeElement("button", undefined, {
      ariaLabel: "Add ingredients to the prompt box",
      textContent: "add",
    });
    const settingsBtn = new FakeElement("button", undefined, {
      ariaLabel: "Settings trigger",
      textContent: "Nano Banana 3 x1",
    });
    const muteBtn = new FakeElement("button", undefined, {
      ariaLabel: "Mute audio",
      textContent: "volume_off",
    });
    const arrowBtn = new FakeElement(
      "button",
      { height: 44, left: 1240, top: 940, width: 44 },
      { textContent: "arrow_forward" },
    );
    const overlay = new FakeElement("div", { height: 500, left: 580, top: 480, width: 740 })
      .addClass("cdk-overlay-pane")
      .append(closeBtn, expandedPrompt, addBtn, settingsBtn, muteBtn, arrowBtn);
    const body = new FakeElement("body").append(hiddenOld, overlay);

    installDom(body, () => arrowBtn);

    const candidates = findGenerateCandidates();
    expect(candidates[0]).toBe(arrowBtn);
    expect(candidates).not.toContain(closeBtn);
    expect(candidates).not.toContain(addBtn);
    expect(candidates).not.toContain(settingsBtn);
    expect(candidates).not.toContain(muteBtn);
  });

  it("picks an unobstructed inset point when the button center is covered", () => {
    const button = new FakeElement("button", { height: 40, left: 100, top: 100, width: 40 });
    const cover = new FakeElement("div");
    const body = new FakeElement("body").append(button, cover);
    // Center is (120, 120); inset (0.3, 0.3) is (112, 112).
    installDom(body, (x, y) => (x === 120 && y === 120 ? cover : button));

    expect(hitPoint(button as unknown as HTMLElement)).toEqual({ x: 112, y: 112 });
  });

  it("returns undefined from hitPoint when the button is outside the viewport", () => {
    const offscreen = new FakeElement("button", { height: 40, left: 100, top: 1200, width: 40 });
    const body = new FakeElement("body").append(offscreen);
    installDom(body, () => offscreen);

    expect(hitPoint(offscreen as unknown as HTMLElement)).toBeUndefined();
  });

  it("prefers an unobstructed Retry button", () => {
    const blockedRetry = new FakeElement(
      "button",
      { height: 32, left: 100, top: 100, width: 80 },
      { ariaLabel: "Retry" },
    );
    const clearRetry = new FakeElement(
      "button",
      { height: 32, left: 300, top: 100, width: 80 },
      { textContent: "Retry" },
    );
    const blocker = new FakeElement("div");
    const body = new FakeElement("body").append(blockedRetry, clearRetry, blocker);
    installDom(body, (x) => (x < 250 ? blocker : clearRetry));

    expect(findRetryCandidates()[0]).toBe(clearRetry);
  });
});
