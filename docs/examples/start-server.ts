import { spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const START = fileURLToPath(new URL("../../apps/bridge/test-server/start.ts", import.meta.url));

const addressSchema = z.object({ key: z.string(), url: z.string() });

export interface RunningServer {
  key: string;
  quit: () => Promise<void>;
  /** Writes one command and waits until the server did it. */
  send: (command: string) => Promise<void>;
  url: string;
}

/** The test server of tabgate, in a process of its own as another program would start it. */
export const startServer = async (): Promise<RunningServer> => {
  const child = spawn(process.execPath, [START], {
    cwd: path.resolve(path.dirname(START), ".."),
    stdio: ["pipe", "pipe", "inherit"],
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const readLine = async (): Promise<unknown> => {
    const { done, value } = await lines.next();
    if (done) {
      throw new Error("The test server ended.");
    }
    return JSON.parse(value) as unknown;
  };
  const { key, url } = addressSchema.parse(await readLine());

  return {
    key,
    quit: () =>
      new Promise((resolve) => {
        child.once("exit", () => {
          resolve();
        });
        child.stdin.end("quit\n");
      }),
    send: async (command) => {
      child.stdin.write(`${command}\n`);
      z.object({ isDone: z.literal(true) }).parse(await readLine());
    },
    url,
  };
};
