import { clickResultSchema, type DebuggerRequest } from "../flow/flow-messages";
import { wait } from "./dom";
import { hitPoint } from "./hit-point";

const SCROLL_SETTLE_MS = 100;
/** For Chrome's bar about the debugger to take its place. */
const BAR_SETTLE_MS = 700;

export type AttemptOutcome = { ok: true } | { ok: false; reason: string; sentInput?: boolean };

interface AskResult {
  error?: string;
  ok: boolean;
}

const ask = async (request: DebuggerRequest): Promise<AskResult> => {
  try {
    const answer: unknown = await chrome.runtime.sendMessage(request);
    const parsed = clickResultSchema.safeParse(answer);
    if (!parsed.success) {
      return { error: "Invalid response from background worker.", ok: false };
    }
    return parsed.data;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), ok: false };
  }
};

const scrollIntoView = (element: HTMLElement, block: ScrollLogicalPosition): void => {
  element.scrollIntoView({ behavior: "instant", block, inline: block });
};

/** Compact, non-sensitive description of an element and what sits at its center for diagnostics. */
export const describeElement = (element: HTMLElement): string => {
  const box = element.getBoundingClientRect();
  const label = element.ariaLabel ?? element.title;
  const cx = Math.round(box.left + box.width / 2);
  const cy = Math.round(box.top + box.height / 2);
  const top =
    typeof document.elementFromPoint === "function" ? document.elementFromPoint(cx, cy) : null;
  const topDesc = top ? `${top.tagName.toLowerCase()}[${top.ariaLabel ?? ""}]` : "none";
  return `${element.tagName.toLowerCase()}[${label}] rect=(${Math.round(box.left)},${Math.round(box.top)},${Math.round(box.width)}x${Math.round(box.height)}) top=${topDesc}`;
};

/** Measures only once the debugger's bar is there, or the click would land beside the button. */
export const clickElementWithDebugger = async (
  element: HTMLElement,
  block: ScrollLogicalPosition,
): Promise<AttemptOutcome> => {
  const held = await ask({ type: "holdDebugger" });
  if (!held.ok) {
    return { ok: false, reason: held.error ?? "holdDebugger failed" };
  }
  await wait(BAR_SETTLE_MS);
  scrollIntoView(element, block);
  await wait(SCROLL_SETTLE_MS);
  const point = hitPoint(element);
  if (!point) {
    await ask({ type: "releaseDebugger" });
    return { ok: false, reason: `no unobstructed point (${describeElement(element)})` };
  }
  const clicked = await ask({ type: "clickAt", ...point });
  return clicked.ok
    ? { ok: true }
    : { ok: false, reason: clicked.error ?? "clickAt failed", sentInput: true };
};

export const focusAndPressEnter = async (
  element: HTMLElement,
  modifiers: number,
): Promise<AttemptOutcome> => {
  const held = await ask({ type: "holdDebugger" });
  if (!held.ok) {
    return { ok: false, reason: held.error ?? "holdDebugger failed" };
  }
  await wait(BAR_SETTLE_MS);
  scrollIntoView(element, "nearest");
  await wait(SCROLL_SETTLE_MS);
  element.focus();
  const active = document.activeElement;
  if (
    active !== element &&
    !(active !== null && typeof element.contains === "function" && element.contains(active))
  ) {
    await ask({ type: "releaseDebugger" });
    return { ok: false, reason: "element did not take focus" };
  }
  const pressed = await ask({ key: "Enter", modifiers, type: "pressKey" });
  return pressed.ok
    ? { ok: true }
    : { ok: false, reason: pressed.error ?? "pressKey failed", sentInput: true };
};
