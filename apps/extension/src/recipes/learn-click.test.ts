import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClickLearner } from "./learn-click";

class FakeTarget {
  tagName = "BUTTON";
  ariaLabel = "Generate arrow";
  title = "";
  textContent = "arrow_forward";
  parentElement = null;
  attributes = [{ name: "aria-label", value: "Generate arrow" }];

  closest(): null {
    return null;
  }

  getAttribute(name: string): string | null {
    return name === "aria-label" ? this.ariaLabel : null;
  }

  getBoundingClientRect(): DOMRect {
    return { bottom: 40, height: 40, left: 0, right: 40, top: 0, width: 40, x: 0, y: 0 } as DOMRect;
  }
}

const makeDoc = () => {
  const listeners = new Set<{ handler: (event: Event) => void; signal?: AbortSignal }>();
  vi.stubGlobal("document", {
    addEventListener: (
      type: string,
      handler: (event: Event) => void,
      options?: AddEventListenerOptions,
    ) => {
      if (type !== "click") {
        return;
      }
      const entry = { handler, signal: options?.signal };
      listeners.add(entry);
      options?.signal?.addEventListener("abort", () => {
        listeners.delete(entry);
      });
    },
  });
  return {
    click: (target: unknown, isTrusted = true) => {
      for (const entry of listeners) {
        entry.handler({ isTrusted, target } as unknown as Event);
      }
    },
    listenerCount: () => listeners.size,
  };
};

describe("createClickLearner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("learns only when a trusted click is followed by the expected effect inside the window", () => {
    const doc = makeDoc();
    const learned: unknown[] = [];
    const controller = new AbortController();
    const learner = createClickLearner({
      context: () => ({ goal: "flow_generate", pageState: "overlay", site: "flow" }),
      onLearned: (recipe) => learned.push(recipe),
      signal: controller.signal,
      windowMs: 5000,
    });

    const target = new FakeTarget();
    doc.click(target, false);
    expect(learner.hasPending()).toBe(false);
    expect(learner.confirmEffect()).toBeUndefined();

    // Click expires when no effect follows.
    doc.click(target, true);
    expect(learner.hasPending()).toBe(true);
    vi.advanceTimersByTime(6000);
    expect(learner.hasPending()).toBe(false);
    expect(learner.confirmEffect()).toBeUndefined();
    expect(learned).toHaveLength(0);

    // Click confirmed within window records once.
    doc.click(target, true);
    const saved = learner.confirmEffect();
    expect(saved?.element.ariaLabel).toBe("Generate arrow");
    expect(learned).toHaveLength(1);
    expect(learner.confirmEffect()).toBeUndefined();
    expect(learned).toHaveLength(1);

    // Never records outside the waiting moment.
    controller.abort();
    expect(doc.listenerCount()).toBe(0);
    doc.click(target, true);
    expect(learner.confirmEffect()).toBeUndefined();
    expect(learned).toHaveLength(1);
  });
});
