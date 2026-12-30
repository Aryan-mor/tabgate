import type { ConnectRequests } from "@packages/bridge/api/connect/connect-requests";
import type { FakeExtension } from "@packages/bridge/api/fake-extension";

export interface TestServer {
  close: () => Promise<void>;
  connectRequests: ConnectRequests;
  fake: FakeExtension;
  goOffline: () => void;
}

type Command = (server: TestServer) => boolean;

const answerPending =
  (action: "allow" | "deny"): Command =>
  ({ connectRequests }) => {
    const pending = connectRequests.pending();
    return pending ? connectRequests[action](pending.code) : false;
  };

const warn =
  (site: "flow" | "gemini"): Command =>
  ({ fake }) => {
    fake.warnings.lock(site, "Unusual activity (made by the test server)");
    return true;
  };

export const COMMANDS: Readonly<Record<string, Command>> = {
  allow: answerPending("allow"),
  deny: answerPending("deny"),
  offline: ({ goOffline }) => {
    goOffline();
    return true;
  },
  "warn flow": warn("flow"),
  "warn gemini": warn("gemini"),
};
