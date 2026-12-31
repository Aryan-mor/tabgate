import { isTrueSoon, pause, wait } from "./dom";

/** The editor notices a selection a moment later. Text written before that is added or lost. */
const SELECTION_MS = 300;
const TIMEOUT_MS = 5000;
const DEFAULT_MIN_RATIO = 0.9;
const DEFAULT_MAX_RATIO = 1.15;
const TAIL_LENGTH = 24;
const MIN_TAIL_LINE_LENGTH = 4;
const MIN_TAIL_WINDOW = 120;
const INVISIBLE_CHARS = /[\u00ad\u200b-\u200d\ufeff]/g;

/** Removes invisible editor characters (ZWSP, ZWNJ, ZWJ, BOM, soft hyphen) and normalises line endings. */
const stripInvisible = (text: string): string =>
  text.replaceAll(/\r\n?/g, "\n").replaceAll(INVISIBLE_CHARS, "");

const linesOf = (text: string): string[] =>
  stripInvisible(text)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** An editor changes empty lines and indents, so only the lines themselves can be compared. */
export const hasSameLines = (one: string, other: string): boolean =>
  linesOf(one).join("\n") === linesOf(other).join("\n");

/** An editor splits lines into paragraphs, so only the other characters can be compared. */
export const withoutSpaces = (text: string): string => text.replaceAll(/\s+/g, "");

/** Strips invisible characters and all whitespace (including NBSP) for tolerant editor checks. */
export const normalizeForCompare = (text: string): string => withoutSpaces(stripInvisible(text));

/** Reads text from either a contenteditable editor or a textarea/input element. */
export const readEditorText = (element: HTMLElement | undefined): string => {
  if (!element) {
    return "";
  }
  if ("value" in element && typeof element.value === "string") {
    return element.value;
  }
  return element.innerText || element.textContent;
};

export interface VerifyTextOptions {
  marker?: string | undefined;
  maxRatio?: number | undefined;
  minRatio?: number | undefined;
}

export interface TextCheckResult {
  actualLength: number;
  expectedLength: number;
  hasMarker: boolean;
  ok: boolean;
  ratio: number;
  reason?: string;
}

const lastMeaningfulLine = (text: string): string | undefined => {
  const lines = stripInvisible(text).split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const compact = normalizeForCompare(lines[index] ?? "");
    if (compact.length >= MIN_TAIL_LINE_LENGTH) {
      return compact;
    }
  }
  return undefined;
};

const hasExpectedTail = (actualCompact: string, expected: string): boolean => {
  const line = lastMeaningfulLine(expected);
  if (!line) {
    return true;
  }
  const tail = line.slice(-TAIL_LENGTH);
  const windowSize = Math.max(tail.length * 4, MIN_TAIL_WINDOW);
  return actualCompact.slice(-windowSize).includes(tail);
};

/**
 * Verifies that an editor kept the full message despite normalisations like joined/split lines,
 * blank lines, NBSP, CRLF, zero-width characters, or a few dropped single-character lines.
 */
export const verifyPastedText = (
  actual: string,
  expected: string,
  options: VerifyTextOptions = {},
): TextCheckResult => {
  const expectedCompact = normalizeForCompare(expected);
  const actualCompact = normalizeForCompare(actual);
  const expectedLength = expectedCompact.length;
  const actualLength = actualCompact.length;
  const markerCompact = options.marker ? normalizeForCompare(options.marker) : "";
  const hasMarker = markerCompact === "" || actualCompact.includes(markerCompact);

  if (expectedLength === 0) {
    return {
      actualLength,
      expectedLength,
      hasMarker,
      ok: actualLength === 0,
      ratio: actualLength === 0 ? 1 : 0,
      ...(actualLength === 0 ? {} : { reason: "expected an empty prompt box" }),
    };
  }
  if (actualLength === 0) {
    return {
      actualLength,
      expectedLength,
      hasMarker,
      ok: false,
      ratio: 0,
      reason: "the prompt box stayed empty",
    };
  }
  const ratio = actualLength / expectedLength;
  if (actualCompact === expectedCompact) {
    return { actualLength, expectedLength, hasMarker: true, ok: true, ratio: 1 };
  }
  const percent = Math.round(ratio * 100);
  if (!hasMarker) {
    return {
      actualLength,
      expectedLength,
      hasMarker: false,
      ok: false,
      ratio,
      reason: `the message marker was not found in the prompt box (${actualLength} of ${expectedLength} characters, ${percent}%)`,
    };
  }
  const minRatio = options.minRatio ?? DEFAULT_MIN_RATIO;
  const maxRatio = options.maxRatio ?? DEFAULT_MAX_RATIO;
  if (ratio < minRatio) {
    return {
      actualLength,
      expectedLength,
      hasMarker,
      ok: false,
      ratio,
      reason: `only ${actualLength} of ${expectedLength} characters appeared in the prompt box (${percent}%)`,
    };
  }
  if (ratio > maxRatio) {
    return {
      actualLength,
      expectedLength,
      hasMarker,
      ok: false,
      ratio,
      reason: `the prompt box has ${actualLength} characters, expected ${expectedLength} (${percent}%)`,
    };
  }
  if (!hasExpectedTail(actualCompact, expected)) {
    return {
      actualLength,
      expectedLength,
      hasMarker,
      ok: false,
      ratio,
      reason: `the end of the message is missing from the prompt box (${actualLength} of ${expectedLength} characters, ${percent}%)`,
    };
  }
  return { actualLength, expectedLength, hasMarker, ok: true, ratio };
};

interface Writing {
  findBox: () => HTMLElement;
  /** Puts the text in place of the selection. */
  insert: (box: HTMLElement) => void;
  isWritten: () => boolean;
}

const replaceText = async (
  { findBox, insert, isWritten }: Writing,
  signal: AbortSignal,
): Promise<boolean> => {
  await pause(signal);
  const box = findBox();
  box.focus();
  getSelection()?.selectAllChildren(box);
  await wait(SELECTION_MS);
  signal.throwIfAborted();
  insert(box);
  return isTrueSoon(isWritten, TIMEOUT_MS, signal);
};

/** Replaces the text of an editor as if it was typed. False when the editor did not take it. */
export const writeText = (
  findBox: () => HTMLElement,
  text: string,
  signal: AbortSignal,
): Promise<boolean> =>
  replaceText(
    {
      findBox,
      insert: () => {
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- the only way to edit that the editor notices
        document.execCommand("insertText", false, text);
      },
      isWritten: () => withoutSpaces(readEditorText(findBox())) === withoutSpaces(text),
    },
    signal,
  );

/** Gives something to an editor as if the user pasted it. */
export const paste = (box: HTMLElement, clipboardData: DataTransfer): void => {
  box.dispatchEvent(
    new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }),
  );
};

/** Replaces the text of an editor by pasting. False when verification fails after waiting. */
export const pasteText = (
  findBox: () => HTMLElement,
  text: string,
  signal: AbortSignal,
  options?: VerifyTextOptions,
): Promise<boolean> =>
  replaceText(
    {
      findBox,
      insert: (box) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", text);
        paste(box, clipboardData);
      },
      isWritten: () => verifyPastedText(readEditorText(findBox()), text, options).ok,
    },
    signal,
  );
