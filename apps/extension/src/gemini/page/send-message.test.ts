import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LearnedRecipe } from "@packages/protocol/recipes";
import { SELECTORS } from "./selectors";
import { ASK_USER_SEND_TEXT, sendMessage } from "./send-message";

class FakeButton {
  ariaDisabled: string | null = null;
  ariaLabel: string | null;
  attributes: { name: string; value: string }[];
  clicks = 0;
  disabled = false;
  tagName = "BUTTON";
  textContent = "";
  title = "";
  type = "button";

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

  matches(selector: string): boolean {
    return selector === "button" || selector === SELECTORS.send;
  }

  scrollIntoView(): void {
    // noop
  }
}

class FakeEditor {
  innerText = "";
  textContent = "";
  tagName = "DIV";
  onPaste?: (editor: FakeEditor) => void;

  closest(): null {
    return null;
  }

  contains(other: unknown): boolean {
    return other === this;
  }

  dispatchEvent(): boolean {
    if (this.onPaste) {
      this.onPaste(this);
      return true;
    }
    this.innerText = "tabgate message 12345678\n\nHello Gemini";
    this.textContent = this.innerText;
    return true;
  }

  focus(): void {
    setActiveElement(this);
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

  scrollIntoView(): void {
    // noop
  }
}

let activeEl: unknown = null;
const setActiveElement = (el: unknown): void => {
  activeEl = el;
};

const setupGemini = (options: {
  clipboardWrite?: (text: string) => Promise<void>;
  editorMissing?: boolean;
  execCommand?: (command: string, showUi: boolean, value?: string) => boolean;
  exchangeAfterClick?: boolean;
  fixedButton?: FakeButton | null;
  learnedButton?: FakeButton | null;
  onPaste?: (editor: FakeEditor) => void;
  onRequest?: (
    raw: { key?: string; modifiers?: number; type: string },
    helpers: { clearEditor: () => void; showExchange: () => void },
  ) => { error?: string; ok: boolean };
}) => {
  const editor = new FakeEditor();
  editor.onPaste = options.onPaste;
  const listeners = new Set<(event: Event) => void>();
  let exchangePresent = false;
  const requests: { key?: string; modifiers?: number; type: string }[] = [];
  const copied: string[] = [];
  activeEl = null;

  const helpers = {
    clearEditor: () => {
      editor.innerText = "";
      editor.textContent = "";
    },
    showExchange: () => {
      exchangePresent = true;
    },
  };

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
  vi.stubGlobal("navigator", {
    clipboard: {
      writeText: (text: string) => {
        copied.push(text);
        return options.clipboardWrite ? options.clipboardWrite(text) : Promise.resolve();
      },
    },
  });
  vi.stubGlobal("document", {
    get activeElement() {
      return activeEl;
    },
    body: {},
    documentElement: {},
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
    elementFromPoint: () => options.fixedButton ?? options.learnedButton ?? null,
    execCommand: options.execCommand,
    querySelector: (selector: string) => {
      if (selector === SELECTORS.promptBox) {
        return options.editorMissing ? null : editor;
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
      if (selector === SELECTORS.promptBox) {
        return options.editorMissing ? [] : [editor];
      }
      if (selector === SELECTORS.send) {
        return options.fixedButton ? [options.fixedButton] : [];
      }
      if (selector === SELECTORS.query && exchangePresent) {
        return [{ parentElement: {}, textContent: "tabgate message 12345678" }];
      }
      if (selector.includes("button")) {
        const list: FakeButton[] = [];
        if (options.fixedButton) {
          list.push(options.fixedButton);
        }
        if (options.learnedButton) {
          list.push(options.learnedButton);
        }
        return list;
      }
      return [];
    },
  });
  vi.stubGlobal("chrome", {
    runtime: {
      sendMessage: vi.fn((raw: { key?: string; modifiers?: number; type: string }) => {
        requests.push(raw);
        if (options.onRequest) {
          return Promise.resolve(options.onRequest(raw, helpers));
        }
        if (raw.type === "clickAt" && options.exchangeAfterClick) {
          exchangePresent = true;
        }
        return Promise.resolve({ ok: true });
      }),
    },
  });

  return {
    copied,
    editor,
    fireClick: (target: unknown, isTrusted = true) => {
      for (const handler of listeners) {
        handler({ isTrusted, target } as unknown as Event);
      }
    },
    requests,
    showExchange: helpers.showExchange,
  };
};

describe("Gemini sendMessage", () => {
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

  it("sends via debugger-click first and stops without trying fallbacks", async () => {
    const fixedButton = new FakeButton("Send message");
    const env = setupGemini({
      exchangeAfterClick: true,
      fixedButton,
    });
    const commit = vi.fn();

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit,
      signal: new AbortController().signal,
    });
    await vi.runAllTimersAsync();
    await promise;

    expect(commit).toHaveBeenCalledTimes(1);
    expect(env.requests.filter((req) => req.type === "clickAt")).toHaveLength(1);
    expect(env.requests.some((req) => req.type === "pressKey")).toBe(false);
    expect(fixedButton.clicks).toBe(0);
    expect(console.info).toHaveBeenCalledWith("[tabgate] Gemini Send sent using debugger-click");
  });

  it("falls back to debugger-ctrl-enter when click is not seen and stops once prompt clears", async () => {
    const fixedButton = new FakeButton("Send message");
    const env = setupGemini({
      fixedButton,
      onRequest: (raw, { clearEditor, showExchange }) => {
        if (raw.type === "pressKey" && raw.modifiers === 2) {
          clearEditor();
          setTimeout(showExchange, 50);
        }
        return { ok: true };
      },
    });

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit: vi.fn(),
      signal: new AbortController().signal,
    });
    await vi.runAllTimersAsync();
    await promise;

    expect(env.requests.filter((req) => req.type === "pressKey")).toEqual([
      { key: "Enter", modifiers: 2, type: "pressKey" },
    ]);
    expect(fixedButton.clicks).toBe(0);
    expect(console.info).toHaveBeenCalledWith(
      "[tabgate] Gemini Send sent using debugger-ctrl-enter",
    );
  });

  it("falls back to debugger-enter when Ctrl+Enter is ignored", async () => {
    const fixedButton = new FakeButton("Send message");
    const env = setupGemini({
      fixedButton,
      onRequest: (raw, { showExchange }) => {
        if (raw.type === "pressKey" && raw.modifiers === 0) {
          showExchange();
        }
        return { ok: true };
      },
    });

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit: vi.fn(),
      signal: new AbortController().signal,
    });
    await vi.runAllTimersAsync();
    await promise;

    expect(env.requests.filter((req) => req.type === "pressKey")).toEqual([
      { key: "Enter", modifiers: 2, type: "pressKey" },
      { key: "Enter", modifiers: 0, type: "pressKey" },
    ]);
    expect(fixedButton.clicks).toBe(0);
    expect(console.info).toHaveBeenCalledWith("[tabgate] Gemini Send sent using debugger-enter");
  });

  it("falls back to script-click last when debugger fails", async () => {
    const fixedButton = new FakeButton("Send message");
    const env = setupGemini({
      fixedButton,
      onRequest: () => ({ error: "debugger unavailable", ok: false }),
    });
    fixedButton.click = () => {
      fixedButton.clicks += 1;
      env.showExchange();
    };

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit: vi.fn(),
      signal: new AbortController().signal,
    });
    await vi.runAllTimersAsync();
    await promise;

    expect(fixedButton.clicks).toBe(1);
    expect(console.info).toHaveBeenCalledWith("[tabgate] Gemini Send sent using script-click");
  });

  it("uses learned recipe via debugger click when fixed Send selector is missing", async () => {
    const learnedButton = new FakeButton("New send arrow");
    const env = setupGemini({
      exchangeAfterClick: true,
      fixedButton: null,
      learnedButton,
      onRequest: (raw, { showExchange }) => {
        if (raw.type === "clickAt") {
          showExchange();
        }
        return { ok: raw.type !== "pressKey" };
      },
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
    expect(env.requests.some((req) => req.type === "clickAt")).toBe(true);
  });

  it("asks the user and learns only when the message appears after a trusted click", async () => {
    const userButton = new FakeButton("Renamed send");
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

    await vi.advanceTimersByTimeAsync(20_000);
    expect(onNotice).toHaveBeenCalledWith(ASK_USER_SEND_TEXT);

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

  it("copies message and waits for user instead of failing immediately when prompt verification fails", async () => {
    const env = setupGemini({
      onPaste: (editor) => {
        editor.innerText = "tabgate message 12345678\n\ntruncated";
        editor.textContent = editor.innerText;
      },
    });
    const onNotice = vi.fn();
    const commit = vi.fn();
    const prompt = "Line one of a long prompt\nLine two with details\nLine three at the very end";

    const promise = sendMessage(prompt, "tabgate message 12345678", {
      commit,
      onNotice,
      signal: new AbortController().signal,
    });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(env.copied).toEqual([`tabgate message 12345678\n\n${prompt}`]);
    expect(onNotice).toHaveBeenCalledWith(
      `${ASK_USER_SEND_TEXT}. The full message was copied to your clipboard.`,
    );

    env.showExchange();
    await vi.advanceTimersByTimeAsync(500);
    await promise;
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("explains what really happened after user wait times out on verification failure", async () => {
    setupGemini({
      onPaste: (editor) => {
        editor.innerText = "unrelated text";
        editor.textContent = editor.innerText;
      },
    });
    const onNotice = vi.fn();

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit: vi.fn(),
      onNotice,
      signal: new AbortController().signal,
    });
    const rejection = expect(promise).rejects.toThrow(/marker was not found/i);
    await vi.advanceTimersByTimeAsync(130_000);
    await rejection;
    expect(onNotice).toHaveBeenCalled();
  });

  it("falls back to execCommand insertText when paste leaves the editor empty", async () => {
    const env = setupGemini({
      execCommand: (_command, _showUi, value) => {
        env.editor.innerText = value ?? "";
        env.editor.textContent = value ?? "";
        return true;
      },
      fixedButton: new FakeButton("Send message"),
      exchangeAfterClick: true,
      onPaste: () => {
        // simulate Gemini ignoring synthetic paste
      },
    });

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit: vi.fn(),
      signal: new AbortController().signal,
    });
    await vi.runAllTimersAsync();
    await promise;

    expect(env.requests.some((req) => req.type === "clickAt")).toBe(true);
  });

  it("waits for user with clipboard copy when prompt box is missing", async () => {
    const env = setupGemini({ editorMissing: true });
    const onNotice = vi.fn();

    const promise = sendMessage("Hello Gemini", "tabgate message 12345678", {
      commit: vi.fn(),
      onNotice,
      signal: new AbortController().signal,
    });

    await vi.advanceTimersByTimeAsync(500);
    expect(env.copied).toEqual(["tabgate message 12345678\n\nHello Gemini"]);
    expect(onNotice).toHaveBeenCalledWith(
      `${ASK_USER_SEND_TEXT}. The full message was copied to your clipboard.`,
    );

    env.showExchange();
    await vi.advanceTimersByTimeAsync(500);
    await promise;
  });
});
