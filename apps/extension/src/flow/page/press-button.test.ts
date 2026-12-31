import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LearnedRecipe } from "@packages/protocol/recipes";
import type { DebuggerRequest } from "../flow-messages";
import { pressGenerate, pressRetry } from "./press-button";
import { SELECTORS } from "./selectors";

class FakeButton {
  ariaDisabled: string | null = null;
  ariaLabel: string | null = "Start generation";
  clicks = 0;
  disabled = false;
  focusable = true;
  parentElement: FakeBox | null = null;
  rect = { height: 40, left: 100, top: 100, width: 40 };
  scrollCalls: ScrollLogicalPosition[] = [];
  tagName = "BUTTON";
  textContent = "";
  title = "";
  type = "button";

  click(): void {
    this.clicks += 1;
  }

  closest(): null {
    return null;
  }

  contains(other: unknown): boolean {
    return other === this;
  }

  focus(): void {
    if (this.focusable) {
      setActiveElement(this);
    }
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
    return (
      selector === "button" ||
      (selector === SELECTORS.generate && this.ariaLabel === "Start generation")
    );
  }

  scrollIntoView(options?: ScrollIntoViewOptions): void {
    this.scrollCalls.push(options?.block ?? "start");
  }
}

class FakeBox {
  parentElement = null;
  rect = { height: 300, left: 100, top: 100, width: 600 };
  tagName = "DIV";
  textContent = "A long prompt";

  closest(): null {
    return null;
  }

  contains(): boolean {
    return false;
  }

  focus(): void {
    setActiveElement(this);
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

  scrollIntoView(): void {
    // noop
  }
}

let activeEl: unknown = null;

const setActiveElement = (element: unknown): void => {
  activeEl = element;
};

const setupEnv = (options: {
  button?: FakeButton | null;
  elementFromPoint?: (x: number, y: number) => unknown;
  onMessage?: (request: DebuggerRequest) => { error?: string; ok: boolean };
  prompt?: FakeBox;
}) => {
  const button = options.button === undefined ? new FakeButton() : options.button;
  const prompt = options.prompt ?? new FakeBox();
  const requests: DebuggerRequest[] = [];
  activeEl = null;

  vi.stubGlobal("HTMLButtonElement", FakeButton);
  vi.stubGlobal("window", { innerHeight: 1080, innerWidth: 1920 });
  vi.stubGlobal("document", {
    get activeElement() {
      return activeEl;
    },
    body: {},
    documentElement: {},
    elementFromPoint: options.elementFromPoint ?? (() => button),
    querySelectorAll: (selector: string) => {
      if (selector === SELECTORS.promptBox) {
        return [prompt];
      }
      if (selector === SELECTORS.generate) {
        return button?.ariaLabel === "Start generation" ? [button] : [];
      }
      if (selector === "button") {
        return button ? [button] : [];
      }
      return [];
    },
  });
  vi.stubGlobal("chrome", {
    runtime: {
      sendMessage: vi.fn((raw: DebuggerRequest) => {
        requests.push(raw);
        return Promise.resolve(options.onMessage ? options.onMessage(raw) : { ok: true });
      }),
    },
  });

  return { button, prompt, requests };
};

const runWithTimers = async <T>(promise: Promise<T>): Promise<T> => {
  await vi.runAllTimersAsync();
  return promise;
};

describe("pressGenerate and pressRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("succeeds on the first strategy and never presses twice when start is seen", async () => {
    let starts = 0;
    const { button, requests } = setupEnv({
      onMessage: (req) => {
        if (req.type === "clickAt") {
          starts += 1;
        }
        return { ok: true };
      },
    });
    const onCandidate = vi.fn();

    const outcome = await runWithTimers(
      pressGenerate({
        countStarts: () => starts,
        onCandidate,
        signal: new AbortController().signal,
      }),
    );

    expect(outcome).toEqual({ ok: true, strategy: "debugger-click" });
    expect(starts).toBe(1);
    expect(onCandidate).toHaveBeenCalledWith(button);
    expect(requests.filter((req) => req.type === "clickAt")).toHaveLength(1);
    expect(console.info).toHaveBeenCalledWith(
      "[tabgate] Flow Generate pressed using debugger-click",
    );
  });

  it("falls back to debugger-button-enter when the button has no unobstructed hit point", async () => {
    let starts = 0;
    const { requests } = setupEnv({
      elementFromPoint: () => ({ tagName: "DIV" }),
      onMessage: (req) => {
        if (req.type === "pressKey" && req.modifiers === 0) {
          starts += 1;
        }
        return { ok: true };
      },
    });

    const outcome = await runWithTimers(
      pressGenerate({ countStarts: () => starts, signal: new AbortController().signal }),
    );

    expect(outcome).toEqual({ ok: true, strategy: "debugger-button-enter" });
    expect(starts).toBe(1);
    expect(requests.filter((req) => req.type === "clickAt")).toHaveLength(0);
    expect(requests.some((req) => req.type === "pressKey" && req.modifiers === 0)).toBe(true);
    expect(console.info).toHaveBeenCalledWith(
      "[tabgate] Flow Generate pressed using debugger-button-enter",
    );
  });

  it("does not mark debugger-ctrl-enter as started when Flow ignores it", async () => {
    const starts = 0;
    const { button, requests } = setupEnv({
      elementFromPoint: () => ({ tagName: "DIV" }),
      onMessage: (req) => ({
        ok:
          req.type === "holdDebugger" || req.type === "releaseDebugger" || req.type === "pressKey",
      }),
    });

    const outcome = await runWithTimers(
      pressGenerate({ countStarts: () => starts, signal: new AbortController().signal }),
    );

    expect(requests.some((req) => req.type === "pressKey" && req.modifiers === 2)).toBe(true);
    expect(outcome.ok).toBe(false);
    expect(button?.clicks).toBe(1);
  });

  it("accepts debugger-ctrl-enter when Flow clears the prompt box", async () => {
    const prompt = new FakeBox();
    const onStart = vi.fn();
    setupEnv({
      elementFromPoint: () => ({ tagName: "DIV" }),
      onMessage: (req) => {
        if (req.type === "pressKey" && req.modifiers === 2) {
          prompt.textContent = "";
          return { ok: true };
        }
        return { ok: req.type === "holdDebugger" || req.type === "releaseDebugger" };
      },
      prompt,
    });

    const outcome = await runWithTimers(
      pressGenerate({ countStarts: () => 0, onStart, signal: new AbortController().signal }),
    );

    expect(outcome).toEqual({ ok: true, strategy: "debugger-ctrl-enter" });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("stops before running any strategy when a start was already seen", async () => {
    const { requests } = setupEnv({});
    let starts = 0;
    const outcome = await runWithTimers(
      pressGenerate({
        beforeAttempt: () => {
          starts += 1;
          return Promise.resolve();
        },
        countStarts: () => starts,
        signal: new AbortController().signal,
      }),
    );
    expect(outcome).toEqual({ ok: true });
    expect(requests).toHaveLength(0);
  });

  it("retries with debugger-click-nearest when the first click was not seen", async () => {
    let clickCount = 0;
    let starts = 0;
    const { button } = setupEnv({
      onMessage: (req) => {
        if (req.type === "clickAt") {
          clickCount += 1;
          if (clickCount === 2) {
            starts += 1;
          }
        }
        return { ok: true };
      },
    });

    const outcome = await runWithTimers(
      pressGenerate({ countStarts: () => starts, signal: new AbortController().signal }),
    );

    expect(outcome).toEqual({ ok: true, strategy: "debugger-click-nearest" });
    expect(button?.scrollCalls).toEqual(["center", "nearest"]);
  });

  it("does not use Ctrl+Enter for Retry", async () => {
    const retry = new FakeButton();
    retry.ariaLabel = "Retry";
    const { requests } = setupEnv({
      button: retry,
      onMessage: () => ({ error: "no debugger", ok: false }),
    });

    const outcome = await runWithTimers(
      pressRetry({ countStarts: () => 0, signal: new AbortController().signal }),
    );

    expect(outcome.ok).toBe(false);
    expect(requests.some((req) => req.type === "pressKey" && req.modifiers === 2)).toBe(false);
    expect(retry.clicks).toBe(1);
  });

  it("skips learned recipes when the fixed selector already succeeded", async () => {
    let starts = 0;
    setupEnv({
      onMessage: (req) => {
        if (req.type === "clickAt") {
          starts += 1;
        }
        return { ok: true };
      },
    });
    const getRecipes = vi.fn(() => Promise.resolve([] as LearnedRecipe[]));

    const outcome = await runWithTimers(
      pressGenerate({
        countStarts: () => starts,
        getRecipes,
        signal: new AbortController().signal,
      }),
    );

    expect(outcome).toEqual({ ok: true, strategy: "debugger-click" });
    expect(getRecipes).not.toHaveBeenCalled();
  });

  it("tries the best learned recipe via debugger click when fixed selectors fail and reports success", async () => {
    let starts = 0;
    const learnedButton = new FakeButton();
    learnedButton.ariaLabel = "Custom Arrow";
    learnedButton.textContent = "go";
    Object.assign(learnedButton, {
      attributes: [{ name: "aria-label", value: "Custom Arrow" }],
      getAttribute: (name: string) => (name === "aria-label" ? "Custom Arrow" : null),
    });

    const requests: DebuggerRequest[] = [];
    vi.stubGlobal("HTMLButtonElement", FakeButton);
    vi.stubGlobal("window", { innerHeight: 1080, innerWidth: 1920 });
    vi.stubGlobal("document", {
      activeElement: null,
      body: {},
      documentElement: {},
      elementFromPoint: () => learnedButton,
      querySelectorAll: (selector: string) => {
        if (selector === SELECTORS.generate || selector === SELECTORS.promptBox) {
          return [];
        }
        return selector.includes("button") ? [learnedButton] : [];
      },
    });
    vi.stubGlobal("chrome", {
      runtime: {
        sendMessage: vi.fn((raw: DebuggerRequest) => {
          requests.push(raw);
          if (raw.type === "clickAt") {
            starts += 1;
          }
          return Promise.resolve({ ok: true });
        }),
      },
    });

    const recipe: LearnedRecipe = {
      consecutiveFailures: 0,
      createdAt: 1000,
      element: { ariaLabel: "Custom Arrow", tag: "button", text: "go" },
      failures: 0,
      goal: "flow_generate",
      id: "rec-1",
      pageState: "default",
      score: 10,
      site: "flow",
      successes: 1,
      updatedAt: 1000,
    };
    const onRecipeOutcome = vi.fn(() => Promise.resolve(true));

    const outcome = await runWithTimers(
      pressGenerate({
        countStarts: () => starts,
        getRecipes: () => Promise.resolve([recipe]),
        onRecipeOutcome,
        signal: new AbortController().signal,
      }),
    );

    expect(outcome).toEqual({ ok: true, recipeId: "rec-1", strategy: "learned-recipe" });
    expect(requests.filter((req) => req.type === "clickAt")).toHaveLength(1);
    expect(onRecipeOutcome).toHaveBeenCalledWith("rec-1", true);
  });

  it("reports failure when a learned recipe click is not seen and never double-clicks after clickAt", async () => {
    const learnedButton = new FakeButton();
    learnedButton.ariaLabel = "Stale Arrow";
    Object.assign(learnedButton, {
      attributes: [{ name: "aria-label", value: "Stale Arrow" }],
      getAttribute: (name: string) => (name === "aria-label" ? "Stale Arrow" : null),
    });

    const requests: DebuggerRequest[] = [];
    vi.stubGlobal("HTMLButtonElement", FakeButton);
    vi.stubGlobal("window", { innerHeight: 1080, innerWidth: 1920 });
    vi.stubGlobal("document", {
      activeElement: null,
      body: {},
      documentElement: {},
      elementFromPoint: () => learnedButton,
      querySelectorAll: (selector: string) => {
        if (selector === SELECTORS.generate || selector === SELECTORS.promptBox) {
          return [];
        }
        return selector.includes("button") ? [learnedButton] : [];
      },
    });
    vi.stubGlobal("chrome", {
      runtime: {
        sendMessage: vi.fn((raw: DebuggerRequest) => {
          requests.push(raw);
          return Promise.resolve(
            raw.type === "clickAt" ? { error: "disconnected", ok: false } : { ok: true },
          );
        }),
      },
    });

    const recipe: LearnedRecipe = {
      consecutiveFailures: 0,
      createdAt: 1000,
      element: { ariaLabel: "Stale Arrow", tag: "button" },
      failures: 0,
      goal: "flow_generate",
      id: "stale-1",
      pageState: "default",
      score: 10,
      site: "flow",
      successes: 1,
      updatedAt: 1000,
    };
    const onRecipeOutcome = vi.fn(() => Promise.resolve(true));

    const outcome = await runWithTimers(
      pressGenerate({
        countStarts: () => 0,
        getRecipes: () => Promise.resolve([recipe]),
        onRecipeOutcome,
        signal: new AbortController().signal,
      }),
    );

    expect(outcome.ok).toBe(false);
    expect(requests.filter((req) => req.type === "clickAt")).toHaveLength(1);
    expect(onRecipeOutcome).toHaveBeenCalledWith("stale-1", false);
  });
});
