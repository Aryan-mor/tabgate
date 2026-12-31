import type { PictureFile } from "@packages/protocol/files";
import { MAX_PROMPT_LENGTH } from "@packages/protocol/limits";
import type { PictureRequest } from "@packages/protocol/pictures";

export const REFERENCE_KINDS = ["object", "person", "place"] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

export const MAX_REFERENCE_DESCRIPTION_LENGTH = 500;

export const FLOW_MINORS_MESSAGE =
  "Google Flow does not accept pictures of children. This picture needs another image system.";

export const FACE_AWAY_LINE =
  "Frame them from behind, at a distance or partly turned away, so that their face is not the focus and never a close-up.";

/** A lone "minor" is also a small defect, so it counts only as the person in a picture. */
const ABOUT_MINORS =
  /\b(?:minors|underage|child(?:ren)?|kids?|under (?:the age of )?18|(?:of|show(?:s|ing)?|depict(?:s|ing)?|includ(?:es?|ing)|contain(?:s|ing)) (?:a |an |the |any )?minor)\b/i;
const ABOUT_PICTURES = /\b(?:photos?|images?|pictures?|uploading|referenc\w*)\b/i;

/** One reference entry that a caller sent to `POST /v1/images/edits`. */
export interface PictureReference {
  description?: string | undefined;
  /** May be omitted when `minor` is true so callers never have to send a child's picture. */
  file?: PictureFile | undefined;
  /** Undefined means legacy caller; treated as a possible person when retrying after a refusal. */
  kind?: ReferenceKind | undefined;
  /** When true, Flow never receives this picture. */
  minor: boolean;
}

/** One ready-to-send attempt for Flow. */
export interface PictureVariant {
  references: readonly PictureFile[];
  request: PictureRequest;
}

/** The first try and, when different, one stricter retry without any person's picture. */
export interface PictureVariants {
  first: PictureVariant;
  retry?: PictureVariant | undefined;
}

export const isMinorsRefusalText = (text: string): boolean =>
  ABOUT_MINORS.test(text) && ABOUT_PICTURES.test(text);

const oneLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

const truncateAtWord = (text: string, maxLength: number): string => {
  if (maxLength <= 0) {
    return "";
  }
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength <= 3) {
    return text.slice(0, maxLength);
  }
  const budget = maxLength - 3;
  const slice = text.slice(0, budget);
  const space = slice.lastIndexOf(" ");
  const cut = space > 0 ? slice.slice(0, space).trimEnd() : slice;
  return `${cut}...`;
};

const renumberImageReferences = (
  prompt: string,
  total: number,
  keptPositions: ReadonlyMap<number, number>,
): string =>
  prompt.replaceAll(/\bImage (\d+)\b/g, (match, rawNumber: string) => {
    const number = Number(rawNumber);
    if (!Number.isInteger(number) || number < 1 || number > total) {
      return match;
    }
    const next = keptPositions.get(number);
    return next === undefined ? "the described person (no reference picture)" : `Image ${next}`;
  });

const fitDescriptions = (descriptions: readonly string[], budget: number): string[] => {
  const nonEmpty = descriptions.map(oneLine).filter(Boolean);
  if (nonEmpty.length === 0 || budget <= 0) {
    return [];
  }
  const lines = nonEmpty.map((text) => `No reference picture: ${text}`);
  if (lines.join("\n").length <= budget) {
    return lines;
  }
  const prefix = "No reference picture: ";
  const overhead = lines.length - 1 + lines.length * prefix.length;
  const available = budget - overhead;
  if (available <= 0) {
    return [];
  }
  const share = Math.floor(available / lines.length);
  if (share < 4) {
    return [];
  }
  return nonEmpty.map((text) => `${prefix}${truncateAtWord(text, share)}`);
};

const composePrompt = (
  basePrompt: string,
  descriptions: readonly string[],
  framing: string,
): string => {
  const maxBase = MAX_PROMPT_LENGTH - framing.length - 1;
  const fittedBase =
    basePrompt.length <= maxBase ? basePrompt : truncateAtWord(basePrompt, maxBase);
  const remainingForDescriptions = MAX_PROMPT_LENGTH - fittedBase.length - framing.length - 2;
  const descriptionLines = fitDescriptions(descriptions, remainingForDescriptions);
  const parts = [fittedBase, ...descriptionLines, framing].filter(Boolean);
  return parts.join("\n");
};

const buildVariant = (
  request: PictureRequest,
  references: readonly PictureReference[],
  shouldDrop: (reference: PictureReference) => boolean,
): PictureVariant => {
  const dropped: PictureReference[] = [];
  const kept: PictureFile[] = [];
  const keptPositions = new Map<number, number>();

  for (const [index, reference] of references.entries()) {
    if (shouldDrop(reference)) {
      dropped.push(reference);
      continue;
    }
    if (reference.file) {
      kept.push(reference.file);
      keptPositions.set(index + 1, kept.length);
    } else {
      dropped.push(reference);
    }
  }

  if (dropped.length === 0) {
    return { references: kept, request };
  }

  const rewritten = renumberImageReferences(request.prompt, references.length, keptPositions);
  const descriptions = dropped.flatMap(({ description }) => (description ? [description] : []));
  const prompt = composePrompt(rewritten, descriptions, FACE_AWAY_LINE);
  return { references: kept, request: { ...request, prompt } };
};

const sameVariant = (a: PictureVariant, b: PictureVariant): boolean =>
  a.request.prompt === b.request.prompt &&
  a.references.length === b.references.length &&
  a.references.every((reference, index) => reference === b.references[index]);

const isPossiblePerson = ({ kind, minor }: PictureReference): boolean =>
  minor || kind === "person" || kind === undefined;

/**
 * First try drops references marked `minor: true`. On a minors refusal, the retry drops every
 * person or unclassified reference while keeping `place` and `object` references.
 */
export const planPictureVariants = (
  request: PictureRequest,
  references: readonly PictureReference[],
): PictureVariants => {
  const first = buildVariant(request, references, ({ minor }) => minor);
  const retry = buildVariant(request, references, isPossiblePerson);
  return sameVariant(first, retry) ? { first } : { first, retry };
};
