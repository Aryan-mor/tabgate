import { afterEach, describe, expect, it, vi } from "vitest";
import { activePromptBox, findSendCandidates } from "./find-send";
import { SELECTORS } from "./selectors";

class FakeButton {
  ariaDisabled: string | null = null;
  ariaLabel: string | null;
  classList = {
    contains: (name: string) => this.classes.includes(name),
  };
  classes: string[];
  disabled = false;
  parentElement: FakeContainer | null = null;
  rect = { height: 40, left: 100, top: 100, width: 40 };
  tagName = "BUTTON";
  textContent = "";
  title = "";
  type = "button";

  constructor(ariaLabel: string | null, classes: string[] = [], textContent = "") {
    this.ariaLabel = ariaLabel;
    this.classes = classes;
    this.textContent = textContent;
  }

  closest(selector: string): FakeContainer | null {
    return this.parentElement?.closest(selector) ?? null;
  }

  contains(other: unknown): boolean {
    return other === this;
  }

  getAttribute(name: string): string | null {
    return name === "aria-label" ? this.ariaLabel : null;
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
    if (selector === "button") {
      return true;
    }
    if (selector === SELECTORS.send) {
      return (
        this.classes.includes("send-button") ||
        (this.ariaLabel !== null &&
          ["Send message", "Send prompt", "Send", "Submit", "Submit message"].includes(
            this.ariaLabel,
          ))
      );
    }
    return false;
  }
}

class FakeContainer {
  buttons: FakeButton[] = [];
  children: unknown[] = [];
  parentElement: FakeContainer | null = null;
  tagName = "INPUT-AREA-V2";

  closest(selector: string): FakeContainer | null {
    return selector === SELECTORS.composer ? this : null;
  }

  contains(other: unknown): boolean {
    return (
      other === this || this.children.includes(other) || this.buttons.includes(other as FakeButton)
    );
  }

  querySelectorAll(selector: string): FakeButton[] {
    return selector === "button" ? this.buttons : [];
  }
}

class FakePrompt {
  parentElement: FakeContainer | null;
  rect = { height: 60, left: 40, top: 200, width: 400 };
  tagName = "DIV";

  constructor(composer: FakeContainer | null = null) {
    this.parentElement = composer;
  }

  closest(selector: string): FakeContainer | null {
    return this.parentElement?.closest(selector) ?? null;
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

const setupDom = (options: {
  allButtons?: FakeButton[];
  elementFromPoint?: (x: number, y: number) => unknown;
  exactButtons?: FakeButton[];
  prompts?: FakePrompt[];
}) => {
  vi.stubGlobal("HTMLButtonElement", FakeButton);
  vi.stubGlobal("window", { innerHeight: 1080, innerWidth: 1920 });
  vi.stubGlobal("document", {
    body: {},
    documentElement: {},
    elementFromPoint: options.elementFromPoint ?? (() => null),
    querySelectorAll: (selector: string) => {
      if (selector === SELECTORS.promptBox) {
        return options.prompts ?? [];
      }
      if (selector === SELECTORS.send) {
        return options.exactButtons ?? [];
      }
      if (selector === "button") {
        return options.allButtons ?? [];
      }
      return [];
    },
  });
};

describe("Gemini find-send", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prefers the visible unobstructed send button inside the active composer", () => {
    const composer = new FakeContainer();
    const prompt = new FakePrompt(composer);
    composer.children.push(prompt);

    const outside = new FakeButton("Send message");
    const blocked = new FakeButton("Send prompt");
    const active = new FakeButton("Send prompt");
    active.parentElement = composer;
    composer.buttons.push(active);

    setupDom({
      elementFromPoint: () => active,
      exactButtons: [outside, blocked, active],
      prompts: [prompt],
    });

    expect(activePromptBox()).toBe(prompt);
    expect(findSendCandidates()[0]).toBe(active);
  });

  it("finds fallback send icons inside the composer and ignores non-send buttons", () => {
    const composer = new FakeContainer();
    const prompt = new FakePrompt(composer);
    composer.children.push(prompt);

    const mic = new FakeButton("Use microphone", [], "mic");
    const stop = new FakeButton("Stop response", [], "stop");
    const disabled = new FakeButton("Send message");
    disabled.disabled = true;
    const arrow = new FakeButton("Run prompt", [], "arrow_upward");
    mic.parentElement = composer;
    stop.parentElement = composer;
    disabled.parentElement = composer;
    arrow.parentElement = composer;
    composer.buttons.push(mic, stop, disabled, arrow);

    setupDom({
      elementFromPoint: () => arrow,
      exactButtons: [disabled],
      prompts: [prompt],
    });

    expect(findSendCandidates()).toEqual([arrow]);
  });

  it("prefers an unobstructed button over a blocked button with the same selector", () => {
    const composer = new FakeContainer();
    const prompt = new FakePrompt(composer);
    composer.children.push(prompt);

    const blocked = new FakeButton("Send message");
    const clear = new FakeButton("Send message");
    blocked.parentElement = composer;
    clear.parentElement = composer;
    composer.buttons.push(blocked, clear);

    setupDom({
      elementFromPoint: () => clear,
      exactButtons: [blocked, clear],
      prompts: [prompt],
    });

    expect(findSendCandidates()[0]).toBe(clear);
  });
});
