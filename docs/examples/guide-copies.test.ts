import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const EXAMPLES = path.dirname(fileURLToPath(import.meta.url));
const GUIDE = path.join(EXAMPLES, "../guide");
const LANGUAGES = ["curl", "python", "typescript"];
const COPY = /^<!-- example: (\S+) -->\n\n```\w+\n(.*?)^```$/gms;

const read = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n");

const pages = readdirSync(GUIDE).map((name) => read(path.join(GUIDE, name)));
const copies = pages.flatMap((page) =>
  [...page.matchAll(COPY)].map(([, file = "", code = ""]) => ({ code, file })),
);

describe("the examples in the guide", () => {
  it("are the same as their files", () => {
    for (const { code, file } of copies) {
      expect(code, file).toBe(read(path.join(EXAMPLES, file)));
    }
  });

  it("have a fenced block after every marker", () => {
    const markers = pages.join("\n").match(/<!-- example:/g);
    expect(copies).toHaveLength(markers?.length ?? 0);
  });

  it("show every example", () => {
    const files = LANGUAGES.flatMap((language) =>
      readdirSync(path.join(EXAMPLES, language)).map((name) => `${language}/${name}`),
    );
    expect(new Set(copies.map(({ file }) => file))).toEqual(new Set(files));
  });
});
