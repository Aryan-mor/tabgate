import { findAll, isVisible } from "../../page/dom";
import { hasArea, hitPoint } from "../../page/hit-point";
import { SELECTORS, TEXTS } from "./selectors";

const MAX_COMPOSER_DEPTH = 6;
const MAX_ICON_TEXT_LENGTH = 24;

const isEnabledButton = (element: Element): element is HTMLButtonElement =>
  element instanceof HTMLButtonElement && !element.disabled && element.ariaDisabled !== "true";

const matchesSelector = (element: Element, selector: string): boolean =>
  typeof element.matches === "function" && element.matches(selector);

const labelOf = (button: HTMLButtonElement): string => {
  const attr = (name: string): string =>
    typeof button.getAttribute === "function" ? (button.getAttribute(name) ?? "") : "";
  return [button.ariaLabel ?? "", button.title, attr("mat-tooltip"), attr("data-tooltip")]
    .filter((part) => part !== "")
    .join(" ")
    .trim();
};

const isNonSendButton = (button: HTMLButtonElement): boolean => {
  const label = labelOf(button);
  if (label !== "" && TEXTS.nonSendButton.test(label)) {
    return true;
  }
  const text = button.textContent.trim();
  return text.length > 0 && text.length <= MAX_ICON_TEXT_LENGTH && TEXTS.nonSendButton.test(text);
};

const isFallbackSendButton = (button: HTMLButtonElement): boolean => {
  if (isNonSendButton(button)) {
    return false;
  }
  if (button.type === "submit") {
    return true;
  }
  if (button.classList.contains("send-button")) {
    return true;
  }
  const label = labelOf(button);
  if (label !== "" && TEXTS.sendButton.test(label)) {
    return true;
  }
  const text = button.textContent.trim();
  return text.length > 0 && text.length <= MAX_ICON_TEXT_LENGTH && TEXTS.sendIcon.test(text);
};

/** Returns the active visible Gemini prompt box, preferring the last visible editor. */
export const activePromptBox = (): HTMLElement | undefined => {
  const all = findAll(SELECTORS.promptBox);
  const visible = all.filter((box) => isVisible(box) && hasArea(box));
  return (visible.length > 0 ? visible : all).at(-1);
};

const composerOf = (prompt: HTMLElement | undefined): HTMLElement | undefined => {
  if (!prompt || typeof prompt.closest !== "function") {
    return undefined;
  }
  return prompt.closest<HTMLElement>(SELECTORS.composer) ?? undefined;
};

const isInsideActiveComposer = (button: HTMLElement, prompt: HTMLElement | undefined): boolean => {
  if (!prompt) {
    return false;
  }
  const composer = composerOf(prompt);
  if (composer !== undefined && typeof composer.contains === "function") {
    return composer.contains(button);
  }
  let container: HTMLElement | null = prompt.parentElement ?? null;
  for (let depth = 0; container && depth < MAX_COMPOSER_DEPTH; depth += 1) {
    if (container === document.body || container === document.documentElement) {
      break;
    }
    if (typeof container.contains === "function" && container.contains(button)) {
      return true;
    }
    container = container.parentElement ?? null;
  }
  return false;
};

const findComposerButtons = (prompt: HTMLElement | undefined): HTMLButtonElement[] => {
  if (!prompt) {
    return [];
  }
  const composer = composerOf(prompt);
  if (composer !== undefined) {
    return findAll("button", composer).filter(
      (button): button is HTMLButtonElement =>
        isEnabledButton(button) &&
        isVisible(button) &&
        hasArea(button) &&
        isFallbackSendButton(button),
    );
  }
  let container: HTMLElement | null = prompt.parentElement ?? null;
  for (let depth = 0; container && depth < MAX_COMPOSER_DEPTH; depth += 1) {
    if (container === document.body || container === document.documentElement) {
      break;
    }
    const found = findAll("button", container).filter(
      (button): button is HTMLButtonElement =>
        isEnabledButton(button) &&
        isVisible(button) &&
        hasArea(button) &&
        isFallbackSendButton(button),
    );
    if (found.length > 0) {
      return found;
    }
    container = container.parentElement ?? null;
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
  const exact = matchesSelector(button, SELECTORS.send) ? 200 : 0;
  const clickable = visible > 0 && hitPoint(button) !== undefined ? 100 : 0;
  return visible + inComposer + exact + clickable + Math.min(index, 24);
};

/**
 * Finds enabled Gemini Send buttons ranked for clicking: visible, inside the active composer,
 * matching known selectors, unobstructed hit-test, and later DOM order.
 */
export const findSendCandidates = (): HTMLButtonElement[] => {
  const prompt = activePromptBox();
  const seen = new Set<HTMLButtonElement>();
  const candidates: HTMLButtonElement[] = [];
  for (const button of findAll(SELECTORS.send)) {
    if (isEnabledButton(button) && !isNonSendButton(button) && !seen.has(button)) {
      seen.add(button);
      candidates.push(button);
    }
  }
  for (const button of findComposerButtons(prompt)) {
    if (!seen.has(button)) {
      seen.add(button);
      candidates.push(button);
    }
  }
  return candidates
    .map((button, index) => ({ button, score: scoreCandidate(button, index, prompt) }))
    .sort((left, right) => right.score - left.score)
    .map(({ button }) => button);
};
