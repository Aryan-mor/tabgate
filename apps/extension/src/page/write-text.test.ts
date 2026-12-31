import { describe, expect, it } from "vitest";
import { hasSameLines, normalizeForCompare, readEditorText, verifyPastedText } from "./write-text";

const PROMPT = 'Title: نامه\n\nThe form is:\n{\n  "hook": "..."\n}';
const MARKER = "tabgate message 12345678";
const LONG_PROMPT = [
  MARKER,
  "",
  "Title: داستان شبانه‌ی نامه",
  "",
  "Write a structured JSON response with all required fields.",
  "Follow every rule carefully:",
  "- Keep lines clear and concise",
  "- Preserve Persian text exactly",
  "- Include realistic camera directions",
  "",
  "Example schema:",
  "{",
  '  "scenes": [',
  "    {",
  '      "id": 1,',
  '      "title": "Opening shot",',
  '      "narration": "در یک شب بارانی نامه روی میز بود.",',
  '      "visual": "Warm desk lamp over an unopened envelope"',
  "    },",
  "    {",
  '      "id": 2,',
  '      "title": "Closing shot",',
  '      "narration": "صبح فردا همه چیز تغییر کرده بود.",',
  '      "visual": "Morning sunlight through tall window curtains"',
  "    }",
  "  ],",
  '  "status": "complete"',
  "}",
  "",
  "Return the final JSON block only.",
].join("\n");

describe("hasSameLines", () => {
  it("ignores the empty lines and indents that an editor changes", () => {
    const shown = 'Title: نامه\n\n\n\nThe form is:\n\n{\n\n"hook": "..."\n\n}\n';
    expect(hasSameLines(shown, PROMPT)).toBe(true);
  });

  it("notices lines that were joined", () => {
    expect(hasSameLines(PROMPT.replaceAll("\n", ""), PROMPT)).toBe(false);
  });

  it("notices a line that was lost", () => {
    expect(hasSameLines(PROMPT.replace("{\n", ""), PROMPT)).toBe(false);
  });
});

describe("normalizeForCompare", () => {
  it("strips invisible characters, CRLF, NBSP, and whitespace", () => {
    const raw = `  ${MARKER}\r\n\u200bTitle:\u00a0نامه\u200c\ufeff\u00ad\t{ }  `;
    expect(normalizeForCompare(raw)).toBe("tabgatemessage12345678Title:نامه{}");
  });
});

describe("readEditorText", () => {
  it("reads value from textarea-like elements and innerText or textContent otherwise", () => {
    const textarea = { innerText: "", textContent: "", value: "typed" } as unknown as HTMLElement;
    const contentEditable = { innerText: "", textContent: "fallback" } as unknown as HTMLElement;
    const rich = { innerText: "visible", textContent: "fallback" } as unknown as HTMLElement;
    expect(readEditorText(textarea)).toBe("typed");
    expect(readEditorText(contentEditable)).toBe("fallback");
    expect(readEditorText(rich)).toBe("visible");
    expect(readEditorText(undefined)).toBe("");
  });
});

describe("verifyPastedText", () => {
  it("accepts long multi-line prompts with joined lines, extra blank lines, NBSP, CRLF, and ZWSP", () => {
    const normalised = LONG_PROMPT.replaceAll("\n\n", "\r\n")
      .replaceAll(" ", "\u00a0\u00a0")
      .replace('{\n  "scenes":', '{"scenes":')
      .replace("Opening shot", "Opening\u200bshot")
      .replace("Closing shot", "Closing\u200dshot")
      .concat("\n\n\u00a0");

    const result = verifyPastedText(normalised, LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(true);
    expect(result.hasMarker).toBe(true);
    expect(result.ratio).toBe(1);
  });

  it("accepts a long prompt when Gemini drops standalone single-character lines", () => {
    const dropped = LONG_PROMPT.replace("\n{\n", "\n").replace("\n}\n", "\n");
    const result = verifyPastedText(dropped, LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(true);
    expect(result.hasMarker).toBe(true);
    expect(result.ratio).toBeGreaterThan(0.95);
  });

  it("accepts a long prompt when markdown bullet markers are normalised away", () => {
    const stripped = LONG_PROMPT.replaceAll("\n- ", "\n");
    const result = verifyPastedText(stripped, LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(true);
  });

  it("rejects an empty prompt box with a clear reason", () => {
    const result = verifyPastedText(" \n\u00a0 ", LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("the prompt box stayed empty");
  });

  it("rejects when the marker is missing", () => {
    const withoutMarker = LONG_PROMPT.replace(MARKER, "older message");
    const result = verifyPastedText(withoutMarker, LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(false);
    expect(result.hasMarker).toBe(false);
    expect(result.reason).toContain("marker was not found");
  });

  it("rejects a truncated long prompt", () => {
    const truncated = LONG_PROMPT.slice(0, Math.floor(LONG_PROMPT.length * 0.6));
    const result = verifyPastedText(truncated, LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("only ");
  });

  it("rejects when the end of the message is missing even if length ratio is high", () => {
    const withoutEnd = LONG_PROMPT.replace("Return the final JSON block only.", "");
    const result = verifyPastedText(withoutEnd, LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("end of the message is missing");
  });

  it("rejects duplicated text in the prompt box", () => {
    const doubled = `${LONG_PROMPT}\n${LONG_PROMPT}`;
    const result = verifyPastedText(doubled, LONG_PROMPT, { marker: MARKER });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("expected ");
  });
});
