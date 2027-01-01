import { SELECTORS, TEXTS } from "./selectors";

const isStartButton = (target: EventTarget | null, knownButtons: ReadonlySet<Element>): boolean => {
  const button = target instanceof Element ? target.closest("button") : null;
  return (
    button !== null &&
    (knownButtons.has(button) ||
      button.matches(SELECTORS.generate) ||
      TEXTS.retry.test(`${button.ariaLabel ?? ""} ${button.textContent}`))
  );
};

const isPromptSent = ({
  altKey,
  ctrlKey,
  isTrusted,
  key,
  metaKey,
  shiftKey,
  target,
}: KeyboardEvent): boolean =>
  isTrusted &&
  key === "Enter" &&
  !shiftKey &&
  !ctrlKey &&
  !altKey &&
  !metaKey &&
  target instanceof Element &&
  target.closest(SELECTORS.promptBox) !== null;

/**
 * Calls back each time something is started in Flow, with the mouse or with the keyboard. The
 * extension's own debugger click counts as trusted too, so it is noticed the same way as the
 * user's press.
 */
export const listenForStart = (
  onStart: () => void,
  knownButtons: ReadonlySet<Element>,
  signal: AbortSignal,
): void => {
  const options = { capture: true, signal };
  document.addEventListener(
    "click",
    ({ isTrusted, target }) => {
      if (isTrusted && isStartButton(target, knownButtons)) {
        onStart();
      }
    },
    options,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (isPromptSent(event)) {
        onStart();
      }
    },
    options,
  );
};
