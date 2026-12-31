import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LearnedRecipe } from "@packages/protocol/recipes";
import { SELECTORS } from "./selectors";
import { sendMessage } from "./send-message";

class FakeButton {
  ariaDisabled: string | null = null;
  ariaLabel: string | null;
  attributes: { name: string; value: string }[];
  clicks = 0;
  disabled = false;
  tagName = "BUTTON";
  textContent = "";
  title = "";

  constructor(ariaLabel: string) {
    this.ariaLabel = ariaLabel;
    this.attributes = [{ name: "aria-label", value: ariaLabel }];
  }

  click(): void {
    this.clicks += 1;
  }

  closest(): null {
    return null;
  }

  contains(other: unknown): boolean {
    return other === this;
  }

  getAttribute(name: string): string | null {
    return name === "aria-label" ? this.ariaLabel : null;
  }

  getBoundingClientRect(): DOMRect {
    return {
      bottom: 140,
      height: 40,
      left: 100,
      right: 140,
      top: 100,
      width: 40,
      x: 100,
      y: 100,
    } as DOMRect;
  }

  scrollIntoView(): void {
    // noop
  }
}

class FakeEditor {
  innerText = "";
  textContent = "";
  tagName = "DIV";

  closest(): null {
    return null;
  }

  dispatchEvent(): boolean {
    this.innerText = "tabgate message 12345678\n\nHello Gemini";
    this.textContent = this.innerText;
    return true;
  }

  focus(): void {
    // noop
  }

  getBoundingClientRect(): DOMRect {
    return {
      bottom: 200,
      height: 80,
      left: 0,
      right: 300,
      top: 120,
      width: 300,
      x: 0,
      y: 120,
    } as DOMRect;
  }
}

const setupGemini = (options: {
  exchangeAfterClick?: boolean;
  fixedButton?: FakeButton | null;
  learnedButton?: FakeButton | null;
}) => {
  const editor = new FakeEditor();
  const listeners = new Set<(event: Event) => void>();
  let exchangePresent = false;
  const requests: unknown[] = [];

  vi.stubGlobal("HTMLButtonElement", FakeButton);
  vi.stubGlobal(
    "DataTransfer",
    class {
      setData(): void {
        // noop
      }
    },
  );
  vi.stubGlobal(
    "ClipboardEvent",
    class {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    },
  );
  vi.stubGlobal("getSelection", () => ({ selectAllChildren: () => undefined }));
  vi.stubGlobal("location", { pathname: "/app/chat-1" });
  vi.stubGlobal("window", { innerHeight: 1080, innerWidth: 1920 });
  vi.stubGlobal("document", {
    addEventListener: (
      type: string,
      handler: (event: Event) => void,
      opts?: AddEventListenerOptions,
    ) => {
      if (type !== "click") {
        return;
      }
      listeners.add(handler);
      opts?.signal?.addEventListener("abort", () => {
        listeners.delete(handler);
      });
    },
    elementFromPoint: () => options.learnedButton ?? options.fixedButton ?? null,
    querySelector: (selector: string) => {
      if (selector === SELECTORS.promptBox) {
        return editor;
      }
      if (selector === SELECTORS.send) {
        return options.fixedButton ?? null;
      }
      if (selector === SELECTORS.signIn) {
        return null;
      }
      return null;
    },
    querySelectorAll: (selector: string) => {
      if (selector === SELECTORS.query && exchangePresent) {
        return [{ parentElement: {}, textContent: "tabgate message 12345678" }];
      }
      if (selector.includes("button") && options.learnedButton) {
        return [options.learnedButton];
      }
      return [];
    },
  });
  vi.stubGlobal("chrome", {
    runtime: {
      sendMessage: vi.fn((raw: { type: string }) => {
        requests.push(raw);
        if (raw.type === "clickAt" && options.exchangeAfterClick) {
          exchangePresent = true;
        }
        return Promise.resolve({ ok: true });
      }),
    },
  });

  return {
    fireClick: (target: unknown, isTrusted = true) => {
      for (const handler of listeners) {
        handler({ isTrusted, target } as unknown as Event);
      }
    },
    requests,
    showExchange: () => {
      exchangePresent = true;
    },
  };
};

describe("Gemini sendMessage learned fallback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses learned recipe via debugger click when fixed Send selector is missing", async () => {
    const learnedButton = new FakeButton("New send arrow");
    const env = setupGemini({
      exchangeAfterClick: true,
      fixedButton: null,
      learnedButton,
    });
    const recipe: LearnedRecipe = {
      consecutiveFailures: 0,
      createdAt: 1000,
      element: { ariaLabel: "New send arrow", tag: "button" },
      failures: 0,
      goal: "gemini_send",
      id: "gem-1",
      pageState: "chat",
      score: 10,
      site: "gemini",
      successes: 1,
      updatedAt: 1000,
    };
    const commit = vi.fn();
    const onRecipeOutcome = vi.fn(() => Promise.resolve(true));

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit,
      getRecipes: () => Promise.resolve([recipe]),
      onRecipeOutcome,
      signal: new AbortController().signal,
    });
    await vi.runAllTimersAsync();
    await promise;

    expect(commit).toHaveBeenCalledTimes(1);
    expect(onRecipeOutcome).toHaveBeenCalledWith("gem-1", true);
    expect(env.requests.some((req) => (req as { type?: string }).type === "clickAt")).toBe(true);
  });

  it("asks the user and learns only when the message appears after a trusted click", async () => {
    const userButton = new FakeButton("Renamed send");
    Object.assign(userButton, { tagName: "BUTTON" });
    const env = setupGemini({
      fixedButton: null,
      learnedButton: null,
    });
    const onNotice = vi.fn();
    const onLearned = vi.fn(() => Promise.resolve(true));
    const commit = vi.fn();

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit,
      getRecipes: () => Promise.resolve([]),
      onLearned,
      onNotice,
      signal: new AbortController().signal,
    });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(onNotice).toHaveBeenCalledWith(
      "tabgate could not find Gemini's Send button. Please press Send yourself.",
    );

    env.fireClick(userButton, true);
    env.showExchange();
    await vi.advanceTimersByTimeAsync(1000);
    await promise;

    expect(commit).toHaveBeenCalledTimes(1);
    expect(onLearned).toHaveBeenCalledTimes(1);
    expect(onLearned).toHaveBeenCalledWith({
      element: {
        ariaLabel: "Renamed send",
        relativeToPrompt: {
          containerSame: false,
          dx: -30,
          dy: -40,
          side: "overlap",
        },
        tag: "button",
      },
      goal: "gemini_send",
      pageState: "chat",
      site: "gemini",
    });
  });
});
