import { findAll, isVisible } from "../../page/dom";
import { SELECTORS, TEXTS } from "./selectors";

export interface Point {
  x: number;
  y: number;
}

const NON_GENERATE_SELECTORS = [
  SELECTORS.addIngredients,
  SELECTORS.aspectRatio,
  SELECTORS.clearPrompt,
  SELECTORS.flowAgent,
  SELECTORS.settings,
].join(", ");

const POINT_FRACTIONS: readonly (readonly [number, number])[] = [
  [0.5, 0.5],
  [0.3, 0.3],
  [0.7, 0.3],
  [0.3, 0.7],
  [0.7, 0.7],
];

const MAX_COMPOSER_DEPTH = 6;

const isEnabledButton = (element: Element): element is HTMLButtonElement =>
  element instanceof HTMLButtonElement && !element.disabled && element.ariaDisabled !== "true";

const hasArea = (element: Element): boolean => {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
};

const isInViewport = ({ x, y }: Point): boolean => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (width <= 0 || height <= 0) {
    return true;
  }
  return x >= 0 && y >= 0 && x < width && y < height;
};

/** Returns an unobstructed point inside the button and viewport, trying center before inner corners. */
export const hitPoint = (button: HTMLElement): Point | undefined => {
  const box = button.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) {
    return undefined;
  }
  const fromPoint = typeof document.elementFromPoint === "function";
  for (const [fx, fy] of POINT_FRACTIONS) {
    const point = { x: box.left + box.width * fx, y: box.top + box.height * fy };
    if (!isInViewport(point)) {
      continue;
    }
    if (!fromPoint) {
      return point;
    }
    const target = document.elementFromPoint(point.x, point.y);
    if (target !== null && button.contains(target)) {
      return point;
    }
  }
  return undefined;
};

/** Returns the active visible prompt editor, preferring an expanded overlay when multiple exist. */
export const activePromptBox = (): HTMLElement | undefined => {
  const boxes = findAll(SELECTORS.promptBox).filter((box) => isVisible(box) && hasArea(box));
  if (boxes.length === 0) {
    return findAll(SELECTORS.promptBox)[0];
  }
  const inOverlay = boxes.filter((box) => box.closest(SELECTORS.composerOverlay) !== null);
  return (inOverlay.length > 0 ? inOverlay : boxes).at(-1);
};

const isInsideActiveComposer = (button: HTMLElement, prompt: HTMLElement | undefined): boolean => {
  if (!prompt) {
    return false;
  }
  const overlay = prompt.closest(SELECTORS.composerOverlay);
  if (overlay !== null) {
    return overlay.contains(button);
  }
  let container: HTMLElement | null = prompt.parentElement;
  for (let depth = 0; container && depth < MAX_COMPOSER_DEPTH; depth += 1) {
    if (container === document.body || container === document.documentElement) {
      break;
    }
    if (container.contains(button)) {
      return true;
    }
    container = container.parentElement;
  }
  return false;
};

const isFallbackGenerateButton = (button: HTMLButtonElement): boolean => {
  if (button.matches(NON_GENERATE_SELECTORS)) {
    return false;
  }
  const label = `${button.ariaLabel ?? ""} ${button.title}`.trim();
  const text = button.textContent.trim();
  if (TEXTS.nonGenerateButton.test(label)) {
    return false;
  }
  if (button.type === "submit") {
    return true;
  }
  if (label !== "" && TEXTS.generateButton.test(label)) {
    return true;
  }
  return TEXTS.arrowIcon.test(text);
};

const findRelativeGenerateButtons = (prompt: HTMLElement | undefined): HTMLButtonElement[] => {
  if (!prompt) {
    return [];
  }
  const overlay = prompt.closest(SELECTORS.composerOverlay);
  if (overlay !== null) {
    return findAll("button", overlay).filter(
      (button): button is HTMLButtonElement =>
        isEnabledButton(button) && hasArea(button) && isFallbackGenerateButton(button),
    );
  }
  let container: HTMLElement | null = prompt.parentElement;
  for (let depth = 0; container && depth < MAX_COMPOSER_DEPTH; depth += 1) {
    if (container === document.body || container === document.documentElement) {
      break;
    }
    const found = findAll("button", container).filter(
      (button): button is HTMLButtonElement =>
        isEnabledButton(button) && hasArea(button) && isFallbackGenerateButton(button),
    );
    if (found.length > 0) {
      return found;
    }
    container = container.parentElement;
  }
  return [];
};

const scoreCandidate = (
  button: HTMLButtonElement,
  index: number,
  prompt: HTMLElement | undefined,
): number => {
  const visible = isVisible(button) && hasArea(button) ? 1000 : 0;
  const inComposer = isInsideActiveComposer(button, prompt) ? 250 : 0;
  const exact = button.matches(SELECTORS.generate) ? 200 : 0;
  const clickable = visible > 0 && hitPoint(button) !== undefined ? 100 : 0;
  return visible + inComposer + exact + clickable + Math.min(index, 24);
};

const rankButtons = (
  buttons: readonly HTMLButtonElement[],
  prompt: HTMLElement | undefined,
): HTMLButtonElement[] =>
  buttons
    .map((button, index) => ({ button, score: scoreCandidate(button, index, prompt) }))
    .sort((left, right) => right.score - left.score)
    .map(({ button }) => button);

/**
 * Finds enabled Generate buttons ranked for clicking: exact selector, visible, inside the active
 * prompt editor (including Flow's expanded overlay), unobstructed hit-test, and later DOM order.
 */
export const findGenerateCandidates = (): HTMLButtonElement[] => {
  const prompt = activePromptBox();
  const seen = new Set<HTMLButtonElement>();
  const candidates: HTMLButtonElement[] = [];
  for (const button of findAll(SELECTORS.generate)) {
    if (isEnabledButton(button) && !seen.has(button)) {
      seen.add(button);
      candidates.push(button);
    }
  }
  for (const button of findRelativeGenerateButtons(prompt)) {
    if (!seen.has(button)) {
      seen.add(button);
      candidates.push(button);
    }
  }
  return rankButtons(candidates, prompt);
};

/** Finds enabled visible Retry buttons, preferring unobstructed ones. */
export const findRetryCandidates = (): HTMLButtonElement[] => {
  const buttons = findAll("button").filter(
    (button): button is HTMLButtonElement =>
      isEnabledButton(button) &&
      isVisible(button) &&
      hasArea(button) &&
      TEXTS.retry.test(`${button.ariaLabel ?? ""} ${button.textContent}`),
  );
  return buttons
    .map((button, index) => ({
      button,
      score: (hitPoint(button) !== undefined ? 100 : 0) + Math.min(index, 24),
    }))
    .sort((left, right) => right.score - left.score)
    .map(({ button }) => button);
};

/** Compact, non-sensitive description of a button and what sits at its center for diagnostics. */
export const describeButton = (button: HTMLElement): string => {
  const box = button.getBoundingClientRect();
  const label = button.ariaLabel ?? button.title;
  const cx = Math.round(box.left + box.width / 2);
  const cy = Math.round(box.top + box.height / 2);
  const top =
    typeof document.elementFromPoint === "function" ? document.elementFromPoint(cx, cy) : null;
  const topDesc = top ? `${top.tagName.toLowerCase()}[${top.ariaLabel ?? ""}]` : "none";
  return `${button.tagName.toLowerCase()}[${label}] rect=(${Math.round(box.left)},${Math.round(box.top)},${Math.round(box.width)}x${Math.round(box.height)}) top=${topDesc}`;
};
