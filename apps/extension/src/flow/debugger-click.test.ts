import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clickInTab,
  holdDebugger,
  keepRendering,
  pressKeyInTab,
  releaseDebugger,
  stopRendering,
} from "./debugger-click";

const TAB_ID = 7;

const fakeChrome = (options: { active?: boolean; attachError?: string } = {}) => {
  const calls: string[] = [];
  const debuggerApi = {
    attach: vi.fn(() => {
      calls.push("attach");
      if (options.attachError !== undefined) {
        return Promise.reject(new Error(options.attachError));
      }
      return Promise.resolve();
    }),
    detach: vi.fn(() => {
      calls.push("detach");
      return Promise.resolve();
    }),
    sendCommand: vi.fn((_target: unknown, _method: string, params?: { type?: string }) => {
      calls.push(params?.type ?? "command");
      return Promise.resolve();
    }),
  };
  const tabs = {
    get: vi.fn(() => Promise.resolve({ active: options.active ?? true })),
    update: vi.fn(() => {
      calls.push("activate");
      return Promise.resolve();
    }),
  };
  vi.stubGlobal("chrome", { debugger: debuggerApi, tabs });
  return { calls, debuggerApi, tabs };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("holdDebugger", () => {
  it("stays attached until it is released, so that the page can measure in between", async () => {
    const { calls } = fakeChrome({ active: false });
    await holdDebugger(TAB_ID);
    expect(calls).toEqual(["activate", "attach"]);
    await releaseDebugger(TAB_ID);
    expect(calls).toEqual(["activate", "attach", "detach"]);
  });
});

describe("keepRendering", () => {
  it("emulates focus, and stays attached over a click until the job ends", async () => {
    const { calls, debuggerApi } = fakeChrome();
    await keepRendering(TAB_ID);
    expect(debuggerApi.sendCommand).toHaveBeenCalledWith(
      { tabId: TAB_ID },
      "Emulation.setFocusEmulationEnabled",
      { enabled: true },
    );
    await clickInTab(TAB_ID, 10, 20);
    await releaseDebugger(TAB_ID);
    expect(calls).not.toContain("detach");
    await stopRendering(TAB_ID);
    expect(calls.at(-1)).toBe("detach");
  });

  it("detaches when the job ended before Chrome attached", async () => {
    const { calls } = fakeChrome();
    const kept = keepRendering(TAB_ID);
    await stopRendering(TAB_ID);
    await kept;
    expect(calls).toEqual(["attach", "detach", "detach"]);
  });

  it("does not fail the job when Chrome refuses the debugger", async () => {
    fakeChrome({ attachError: "Cannot attach to this target" });
    await expect(keepRendering(TAB_ID)).resolves.toBeUndefined();
    await stopRendering(TAB_ID);
  });
});

describe("clickInTab", () => {
  it("moves, presses and releases the mouse, then detaches", async () => {
    const { calls, debuggerApi } = fakeChrome();
    await clickInTab(TAB_ID, 10, 20);
    expect(calls).toEqual(["attach", "mouseMoved", "mousePressed", "mouseReleased", "detach"]);
    expect(debuggerApi.sendCommand).toHaveBeenCalledWith(
      { tabId: TAB_ID },
      "Input.dispatchMouseEvent",
      {
        button: "left",
        clickCount: 1,
        type: "mousePressed",
        x: 10,
        y: 20,
      },
    );
  });

  it("brings a hidden tab to the front first", async () => {
    const { calls, tabs } = fakeChrome({ active: false });
    await clickInTab(TAB_ID, 10, 20);
    expect(calls[0]).toBe("activate");
    expect(tabs.update).toHaveBeenCalledWith(TAB_ID, { active: true });
  });

  it("still clicks when the debugger was already attached", async () => {
    const { calls } = fakeChrome({
      attachError: "Another debugger is already attached to the tab",
    });
    await clickInTab(TAB_ID, 10, 20);
    expect(calls).toContain("mouseReleased");
  });

  it("fails and detaches when attaching is refused", async () => {
    const { calls } = fakeChrome({ attachError: "Cannot access a chrome:// URL" });
    await expect(clickInTab(TAB_ID, 10, 20)).rejects.toThrow("Could not attach the debugger");
    expect(calls).toEqual(["attach"]);
  });

  it("detaches and fails when a mouse event is refused", async () => {
    const { calls, debuggerApi } = fakeChrome();
    debuggerApi.sendCommand.mockRejectedValueOnce(new Error("Detached while handling command"));
    await expect(clickInTab(TAB_ID, 10, 20)).rejects.toThrow("Detached while handling command");
    expect(calls).toContain("detach");
  });

  it("gives up when a debugger call hangs", async () => {
    vi.useFakeTimers();
    const { debuggerApi } = fakeChrome();
    debuggerApi.attach.mockImplementationOnce(() => new Promise(() => undefined));
    const click = clickInTab(TAB_ID, 10, 20);
    const outcome = expect(click).rejects.toThrow("Debugger attach timed out after 10 s.");
    await vi.advanceTimersByTimeAsync(10_000);
    await outcome;
  });
});

describe("pressKeyInTab", () => {
  it("dispatches keyDown with carriage return and keyUp for plain Enter, then detaches", async () => {
    const { calls, debuggerApi } = fakeChrome();
    await pressKeyInTab(TAB_ID, "Enter");
    expect(calls).toEqual(["attach", "keyDown", "keyUp", "detach"]);
    expect(debuggerApi.sendCommand).toHaveBeenCalledWith(
      { tabId: TAB_ID },
      "Input.dispatchKeyEvent",
      {
        code: "Enter",
        key: "Enter",
        modifiers: 0,
        nativeVirtualKeyCode: 13,
        text: "\r",
        type: "keyDown",
        unmodifiedText: "\r",
        windowsVirtualKeyCode: 13,
      },
    );
  });

  it("dispatches rawKeyDown with modifiers and keyUp for Ctrl+Enter", async () => {
    const { calls, debuggerApi } = fakeChrome();
    await pressKeyInTab(TAB_ID, "Enter", 2);
    expect(calls).toEqual(["attach", "rawKeyDown", "keyUp", "detach"]);
    expect(debuggerApi.sendCommand).toHaveBeenCalledWith(
      { tabId: TAB_ID },
      "Input.dispatchKeyEvent",
      {
        code: "Enter",
        key: "Enter",
        modifiers: 2,
        nativeVirtualKeyCode: 13,
        type: "rawKeyDown",
        windowsVirtualKeyCode: 13,
      },
    );
  });

  it("detaches when sending a key fails", async () => {
    const { calls, debuggerApi } = fakeChrome();
    debuggerApi.sendCommand.mockRejectedValueOnce(new Error("Key failed"));
    await expect(pressKeyInTab(TAB_ID, "Enter")).rejects.toThrow("Key failed");
    expect(calls).toContain("detach");
  });
});
