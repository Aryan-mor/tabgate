const DEBUGGER_PROTOCOL = "1.3";
/**
 * A single chrome.debugger call can hang on a hidden tab until the whole picture times out,
 * so each call gets this long before the page falls back to the user's own press.
 */
const DEBUGGER_COMMAND_TIMEOUT_MS = 10_000;

type Debuggee = chrome.debugger.Debuggee;

/** Tabs with a running job. Their debugger stays attached, so that they keep drawing. */
const rendering = new Set<number>();

const withTimeout = <T>(promise: Promise<T>, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(`Debugger ${label} timed out after ${DEBUGGER_COMMAND_TIMEOUT_MS / 1000} s.`),
      );
    }, DEBUGGER_COMMAND_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
};

/** Chrome slows down hidden tabs, where debugger input can hang, so the tab comes to the front. */
const activateTab = async (tabId: number): Promise<void> => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active) {
      await chrome.tabs.update(tabId, { active: true });
    }
  } catch {
    // Best effort: the command timeout still guards a tab that cannot be activated.
  }
};

const attach = async (target: Debuggee): Promise<void> => {
  try {
    await withTimeout(chrome.debugger.attach(target, DEBUGGER_PROTOCOL), "attach");
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (!text.toLowerCase().includes("already attached")) {
      throw new Error(`Could not attach the debugger to the Flow tab: ${text}`, { cause: error });
    }
  }
};

const detach = async (target: Debuggee): Promise<void> => {
  try {
    await withTimeout(chrome.debugger.detach(target), "detach");
  } catch {
    // Already detached, because the tab closed or the user dismissed the debugger bar.
  }
};

const sendMouse = (target: Debuggee, params: Record<string, unknown>): Promise<unknown> =>
  withTimeout(chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", params), "click");

const sendKey = (target: Debuggee, params: Record<string, unknown>): Promise<unknown> =>
  withTimeout(chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", params), "key");

export const holdDebugger = async (tabId: number): Promise<void> => {
  await activateTab(tabId);
  await attach({ tabId });
};

/** Detaches, unless a running job still holds the tab. */
export const releaseDebugger = (tabId: number): Promise<void> =>
  rendering.has(tabId) ? Promise.resolve() : detach({ tabId });

export const stopRendering = (tabId: number): Promise<void> => {
  rendering.delete(tabId);
  return detach({ tabId });
};

/**
 * Lets a hidden or minimized tab draw as a shown one does, until `stopRendering`. Chrome draws
 * nothing there otherwise, and Flow then never shows what a click changed. Never rejects.
 */
export const keepRendering = async (tabId: number): Promise<void> => {
  rendering.add(tabId);
  const target: Debuggee = { tabId };
  try {
    await attach(target);
    // The job can have ended while Chrome attached.
    if (!rendering.has(tabId)) {
      await detach(target);
      return;
    }
    await withTimeout(
      chrome.debugger.sendCommand(target, "Emulation.setFocusEmulationEnabled", { enabled: true }),
      "focus emulation",
    );
  } catch {
    // Best effort: a tab that is shown works without it.
  }
};

/**
 * Clicks at a point in the Flow tab the way a real mouse does. Flow ignores clicks from scripts,
 * but it accepts these, because Chrome marks debugger input as trusted.
 */
export const clickInTab = async (tabId: number, x: number, y: number): Promise<void> => {
  await holdDebugger(tabId);
  const target: Debuggee = { tabId };
  try {
    await sendMouse(target, { type: "mouseMoved", x, y });
    const press = { button: "left", clickCount: 1, x, y };
    await sendMouse(target, { ...press, type: "mousePressed" });
    await sendMouse(target, { ...press, type: "mouseReleased" });
  } finally {
    await releaseDebugger(tabId);
  }
};

/** Sends a trusted Enter key press (with optional CDP modifiers bitmask, e.g. 2 for Ctrl). */
export const pressKeyInTab = async (tabId: number, key: "Enter", modifiers = 0): Promise<void> => {
  await holdDebugger(tabId);
  const target: Debuggee = { tabId };
  try {
    const base = {
      code: key,
      key,
      modifiers,
      nativeVirtualKeyCode: 13,
      windowsVirtualKeyCode: 13,
    };
    const down =
      modifiers === 0
        ? { ...base, text: "\r", type: "keyDown", unmodifiedText: "\r" }
        : { ...base, type: "rawKeyDown" };
    await sendKey(target, down);
    await sendKey(target, { ...base, type: "keyUp" });
  } finally {
    await releaseDebugger(tabId);
  }
};
