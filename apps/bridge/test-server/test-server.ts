/**
 * The real API with a pretended Chrome extension, on a free port, for programs that try their code
 * against tabgate. It prints one JSON line with `url` and `key`, then takes commands on stdin:
 * `allow`, `deny`, `warn flow`, `warn gemini`, `offline` and `quit`. Each is answered with a line.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { createAppBook } from "@packages/bridge/api/apps/app-book";
import { createAppFile } from "@packages/bridge/api/apps/app-file";
import { createConnectRequests } from "@packages/bridge/api/connect/connect-requests";
import { createConversationFile } from "@packages/bridge/api/conversation-file";
import { startFakeExtension, TOKEN, type FakeExtension } from "@packages/bridge/api/fake-extension";
import { createFlowProjectFile } from "@packages/bridge/api/flow-project-file";
import { createProjectFile } from "@packages/bridge/api/projects/project-book";
import { createVideoBudget } from "@packages/bridge/api/video-budget";
import { createVideoStore } from "@packages/bridge/api/video-store";
import manifest from "../package.json" with { type: "json" };
import { COMMANDS, type TestServer } from "./commands";

const print = (value: object): void => {
  process.stdout.write(`${JSON.stringify(value)}\n`);
};

const startServer = async (): Promise<TestServer> => {
  const folder = mkdtempSync(path.join(tmpdir(), "tabgate-test-server-"));
  const file = (name: string): string => path.join(folder, name);
  const connectRequests = createConnectRequests();
  let isOffline = false;

  const fake: FakeExtension = await startFakeExtension({
    apps: createAppBook(undefined, createAppFile(file("apps.json"))),
    connectRequests,
    conversations: createConversationFile(file("conversations.json")),
    flowProject: createFlowProjectFile(file("flow-project.json")),
    host: {
      chromeState: () => (isOffline ? "offline" : "connected"),
      readAccounts: () => [],
      version: manifest.version,
      warnings: { find: (site) => fake.warnings.find(site) },
    },
    projects: createProjectFile(file("projects.json")),
    videos: { budget: createVideoBudget(), store: createVideoStore(file("videos")) },
  });

  return {
    close: async () => {
      await fake.door.close();
      rmSync(folder, { force: true, recursive: true });
    },
    connectRequests,
    fake,
    goOffline: () => {
      isOffline = true;
      fake.extension.closed();
    },
  };
};

const server = await startServer();
let closing: Promise<void> | undefined;
const quit = (): void => {
  closing ??= server.close().finally(() => process.exit(0));
};

createInterface({ input: process.stdin })
  .on("line", (line) => {
    const name = line.trim();
    if (name === "quit") {
      quit();
      return;
    }
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    print({ command: name, isDone: command?.(server) ?? false });
  })
  .on("close", quit);
process.on("SIGINT", quit);
process.on("SIGTERM", quit);

print({ key: TOKEN, url: `http://127.0.0.1:${server.fake.door.port}` });
