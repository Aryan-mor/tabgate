import { describe, expect, it } from "vitest";
import { MAX_PROMPT_LENGTH } from "@packages/protocol/limits";
import { fakePng } from "../fake-extension";
import {
  FACE_AWAY_LINE,
  isMinorsRefusalText,
  MAX_REFERENCE_DESCRIPTION_LENGTH,
  planPictureVariants,
  type PictureReference,
} from "./minors";

const child = fakePng(100, 100, 1);
const adult = fakePng(100, 100, 2);
const place = fakePng(100, 100, 3);
const object = fakePng(100, 100, 4);

const makeRequest = (prompt: string) => ({ prompt, shape: "16:9" as const, size: "1k" as const });

describe("detecting Flow minors refusals", () => {
  it.each([
    "Flow doesn't support uploading or referencing photos of minors right now.",
    "FLOW DOESN'T SUPPORT UPLOADING OR REFERENCING PHOTOS OF MINORS RIGHT NOW.",
    "Images of children cannot be used as a reference.",
    "We can't use photos of people under 18.",
    "Uploading pictures of underage people is not supported.",
    "Photos of a child can't be uploaded.",
    "Images depicting a minor can't be used.",
    "This picture shows a minor and cannot be referenced.",
    "Cannot reference images including a minor.",
    "We do not allow pictures of people under the age of 18.",
  ])("matches %s", (message) => {
    expect(isMinorsRefusalText(message)).toBe(true);
  });

  it.each([
    "The image has a minor defect.",
    "A minor error happened.",
    "The minority view of the photo was cropped.",
    "Your daily limit for images is reached.",
    "No picture",
    "Unusual activity",
    "Minors are mentioned in the text policy.",
    "A child is a person under 18.",
  ])("does not match %s", (message) => {
    expect(isMinorsRefusalText(message)).toBe(false);
  });
});

describe("planning picture variants", () => {
  it("leaves a legacy request untouched on the first try and drops unknown refs on retry", () => {
    const references: PictureReference[] = [
      { file: adult, minor: false },
      { file: place, minor: false },
    ];
    const { first, retry } = planPictureVariants(
      makeRequest("Both from Image 1 and Image 2."),
      references,
    );
    expect(first.references).toEqual([adult, place]);
    expect(first.request.prompt).toBe("Both from Image 1 and Image 2.");
    expect(retry?.references).toEqual([]);
    expect(retry?.request.prompt).toContain(FACE_AWAY_LINE);
  });

  it("never includes a minor reference, adds description and framing, and renumbers images", () => {
    const references: PictureReference[] = [
      { description: "Sam, boy in blue jacket", file: child, kind: "person", minor: true },
      { description: "Maya, woman in red coat", file: adult, kind: "person", minor: false },
      { file: place, kind: "place", minor: false },
    ];
    const { first, retry } = planPictureVariants(
      makeRequest("Sam (Image 1) and Maya (Image 2) stand at Image 3."),
      references,
    );
    expect(first.references).toEqual([adult, place]);
    expect(first.request.prompt).toContain(
      "Sam (the described person (no reference picture)) and Maya (Image 1) stand at Image 2.",
    );
    expect(first.request.prompt).toContain("No reference picture: Sam, boy in blue jacket");
    expect(first.request.prompt).toContain(FACE_AWAY_LINE);

    expect(retry?.references).toEqual([place]);
    expect(retry?.request.prompt).toContain("No reference picture: Sam, boy in blue jacket");
    expect(retry?.request.prompt).toContain("No reference picture: Maya, woman in red coat");
    expect(retry?.request.prompt).toContain("stand at Image 1.");
    expect(retry?.request.prompt).toContain(FACE_AWAY_LINE);
  });

  it("adds framing even when a minor reference has no description or file", () => {
    const { first, retry } = planPictureVariants(makeRequest("At the park"), [
      { kind: "person", minor: true },
      { file: place, kind: "place", minor: false },
    ]);
    expect(first.references).toEqual([place]);
    expect(first.request.prompt).toContain(FACE_AWAY_LINE);
    expect(first.request.prompt).not.toContain("No reference picture:");
    expect(retry).toBeUndefined();
  });

  it("keeps place and object references on retry and skips retry when identical", () => {
    const placeAndObject: PictureReference[] = [
      { file: place, kind: "place", minor: false },
      { file: object, kind: "object", minor: false },
    ];
    expect(planPictureVariants(makeRequest("A quiet room"), placeAndObject).retry).toBeUndefined();
    expect(planPictureVariants(makeRequest("A boat"), []).retry).toBeUndefined();

    const mixed: PictureReference[] = [
      { description: "Adult", file: adult, kind: "person", minor: false },
      { file: place, kind: "place", minor: false },
      { file: object, kind: "object", minor: false },
    ];
    const { retry } = planPictureVariants(makeRequest("Adult holds Image 3 in Image 2"), mixed);
    expect(retry?.references).toEqual([place, object]);
    expect(retry?.request.prompt).toContain("holds Image 2 in Image 1");
  });

  it("keeps the worst-case prompt within MAX_PROMPT_LENGTH with framing preserved", () => {
    const longPrompt = "word ".repeat(MAX_PROMPT_LENGTH / 5).slice(0, MAX_PROMPT_LENGTH);
    const longDescription = "x".repeat(MAX_REFERENCE_DESCRIPTION_LENGTH);
    const { first } = planPictureVariants(makeRequest(longPrompt), [
      { description: longDescription, kind: "person", minor: true },
    ]);
    expect(first.request.prompt.length).toBeLessThanOrEqual(MAX_PROMPT_LENGTH);
    expect(first.request.prompt).toContain(FACE_AWAY_LINE);

    const fiveMinors: PictureReference[] = Array.from({ length: 5 }, (_, index) => ({
      description: `Child ${index} ${"desc ".repeat(90)}`.slice(
        0,
        MAX_REFERENCE_DESCRIPTION_LENGTH,
      ),
      kind: "person",
      minor: true,
    }));
    const mediumPrompt = "scene ".repeat(1500);
    const many = planPictureVariants(makeRequest(mediumPrompt), fiveMinors);
    expect(many.first.request.prompt.length).toBeLessThanOrEqual(MAX_PROMPT_LENGTH);
    expect(many.first.request.prompt).toContain(FACE_AWAY_LINE);

    const unbroken = "a".repeat(MAX_PROMPT_LENGTH);
    const cut = planPictureVariants(makeRequest(unbroken), [{ minor: true }]);
    expect(cut.first.request.prompt.length).toBeLessThanOrEqual(MAX_PROMPT_LENGTH);
    expect(cut.first.request.prompt).toContain(FACE_AWAY_LINE);
  });
});
