import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakePng } from "@packages/bridge/api/fake-extension";
import { findPrograms } from "./programs";
import { startServer, type RunningServer } from "./start-server";

const EXAMPLES = path.dirname(fileURLToPath(import.meta.url));
const TIMEOUT_MS = 60_000;
const programs = findPrograms();

let server: RunningServer;
let folder: string;

beforeAll(async () => {
  folder = mkdtempSync(path.join(tmpdir(), "tabgate-examples-"));
  writeFileSync(path.join(folder, "reference.png"), fakePng().bytes);
  server = await startServer();
}, TIMEOUT_MS);

afterAll(async () => {
  await server.quit();
  rmSync(folder, { force: true, recursive: true });
});

/** Runs one example. `onOutput` sees everything that was written so far. */
const run = (
  program: string,
  file: string,
  args: string[] = [],
  onOutput: (text: string) => void = () => undefined,
): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn(program, [path.join(EXAMPLES, file), ...args], {
      cwd: folder,
      env: { ...process.env, TABGATE_KEY: server.key, TABGATE_URL: server.url },
    });
    let output = "";
    let errors = "";
    child.stdout.on("data", (part: Buffer) => {
      output += part.toString("utf8");
      onOutput(output);
    });
    child.stderr.on("data", (part: Buffer) => {
      errors += part.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(output);
      } else {
        reject(new Error(`${file} ended with ${code}.\n${output}\n${errors}`));
      }
    });
  });

/** Runs an example that asks to connect, and allows it once it shows its code. */
const runConnect = async (program: string, file: string): Promise<string> => {
  let allowed: Promise<void> | undefined;
  const output = await run(program, file, [], (text) => {
    if (/Code \w{4}/.test(text)) {
      allowed ??= server.send("allow");
    }
  });
  await allowed;
  return output;
};

const saved = (name: string): boolean => existsSync(path.join(folder, name));

const LANGUAGES = [
  ["curl", "sh"],
  ["python", "py"],
  ["typescript", "ts"],
] as const;

describe.each(LANGUAGES)("the %s examples", (language, extension) => {
  const program = programs[language];
  // In CI every example must run. On a computer without the program they are skipped.
  const test = it.skipIf(!program && !process.env.CI);
  const file = (name: string): string => `${language}/${name}.${extension}`;

  test(
    "connect with one click",
    async () => {
      const output = await runConnect(program ?? language, file("connect"));
      expect(output).toContain("Connected as app ");
      expect(output).not.toContain("tg_");
    },
    TIMEOUT_MS,
  );

  test(
    "send a chat message and make a picture",
    async () => {
      const output = await run(program ?? language, file("first-request"));
      expect(output).toContain("answer ");
      expect(saved("picture.png")).toBe(true);
    },
    TIMEOUT_MS,
  );

  test(
    "follow a long request",
    async () => {
      const output = await run(program ?? language, file("long-request"));
      expect(output).toContain("Saved long-picture.png");
    },
    TIMEOUT_MS,
  );
});

describe("the other TypeScript examples", () => {
  const node = process.execPath;

  it(
    "goes on in a chat",
    async () => {
      const output = await run(node, "typescript/chat.ts");
      expect(output).toMatch(/\/app\/chat\d+: answer /);
    },
    TIMEOUT_MS,
  );

  it(
    "edits a picture",
    async () => {
      await run(node, "typescript/edit-picture.ts", ["reference.png"]);
      expect(saved("edited.png")).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    "uses the optional features",
    async () => {
      const output = await run(node, "typescript/optional-features.ts");
      expect(output).toContain("tabgate.project");
      expect(output).toContain("The picture is in the Flow project");
    },
    TIMEOUT_MS,
  );

  it(
    "shows a warning with the way to tabgate's page",
    async () => {
      await server.send("warn flow");
      const output = await run(node, "typescript/optional-features.ts");
      expect(output).toContain("flow warned:");
      expect(output).toContain("tabgate://open");
    },
    TIMEOUT_MS,
  );
});
