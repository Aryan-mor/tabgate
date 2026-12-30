/** Starts the test server from the source, which Vite resolves: `node test-server/start.ts`. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const folder = path.dirname(fileURLToPath(import.meta.url));

await runnerImport(path.join(folder, "test-server.ts"), {
  configFile: false,
  logLevel: "silent",
  root: path.dirname(folder),
});
