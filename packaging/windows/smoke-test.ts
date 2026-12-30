/**
 * Builds the portable folder in a temporary directory and runs its own Node: start in the
 * background, look, stop. It uses free ports, a temporary data folder and a stand-in for the
 * keychain, so nothing of this computer is read or changed.
 */
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { findSources, writePackage } from "./build-package.ts";

const execute = promisify(execFile);

/** Keeps the secrets in one file instead of the keychain. */
const KEYRING_STAND_IN = `import { readFileSync, writeFileSync } from "node:fs";
const file = process.env.TABGATE_SMOKE_SECRETS;
const read = () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return {}; } };
const save = (all) => writeFileSync(file, JSON.stringify(all));
export class AsyncEntry {
  constructor(service, name) { this.name = name; }
  async getSecret() { const saved = read()[this.name]; return saved && [...Buffer.from(saved, "base64")]; }
  async setSecret(secret) { save({ ...read(), [this.name]: Buffer.from(secret).toString("base64") }); }
  async deletePassword() { const all = read(); delete all[this.name]; save(all); }
}
`;

const check = (isRight: boolean, what: string): void => {
  if (!isRight) {
    throw new Error(`Failed: ${what}`);
  }
  console.info(`ok: ${what}`);
};

const freePort = async (): Promise<number> => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  return typeof address === "object" && address ? address.port : 0;
};

const isFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => {
      resolve(false);
    });
    server.listen(port, "127.0.0.1", () => {
      server.close(() => {
        resolve(true);
      });
    });
  });

/** Takes the real keychain out of the copy, so it cannot be reached at all. */
const replaceKeyring = (app: string): void => {
  const modules = path.join(app, "node_modules", "@napi-rs");
  rmSync(modules, { force: true, recursive: true });
  mkdirSync(path.join(modules, "keyring"), { recursive: true });
  const manifest = { exports: "./index.js", name: "@napi-rs/keyring", type: "module" };
  writeFileSync(path.join(modules, "keyring", "package.json"), JSON.stringify(manifest));
  writeFileSync(path.join(modules, "keyring", "index.js"), KEYRING_STAND_IN);
};

const run = async (root: string): Promise<void> => {
  const out = path.join(root, "package");
  const license = path.join(root, "node-license");
  writeFileSync(license, "A stand-in for the license of Node.\n");
  writePackage(findSources(process.execPath, license), out);
  replaceKeyring(path.join(out, "app"));

  const data = path.join(root, "data");
  mkdirSync(path.join(data, "tabgate"), { recursive: true });
  // No look at GitHub.
  writeFileSync(path.join(data, "tabgate", "updates.json"), '{ "checkAutomatically": false }');
  const ports = { api: await freePort(), control: await freePort(), extension: await freePort() };
  const env = {
    ...process.env,
    APPDATA: data,
    LOCALAPPDATA: path.join(root, "local"),
    TABGATE_API_PORT: String(ports.api),
    TABGATE_CONTROL_PORT: String(ports.control),
    TABGATE_EXTENSION_PORT: String(ports.extension),
    TABGATE_SMOKE_SECRETS: path.join(root, "secrets.json"),
    XDG_CONFIG_HOME: data,
  };
  const tabgate = async (...args: string[]): Promise<string> => {
    const node = path.join(out, "node.exe");
    const script = path.join(out, "app", "tabgate.js");
    const { stdout } = await execute(node, [script, ...args], { env, timeout: 60_000 });
    return stdout;
  };

  try {
    check((await tabgate("start")).includes("tabgate started."), "starts in the background");
    check((await tabgate("status", "--json")).includes('"state":"running"'), "answers status");
    const hello = await fetch(`http://127.0.0.1:${ports.api}/tabgate/v1/hello`);
    check(hello.ok, "serves the API");
    const page = await fetch(`http://127.0.0.1:${ports.control}/`);
    check((await page.text()).includes('<div id="root">'), "serves the control page");
    check((await tabgate("stop")).includes("tabgate stopped."), "stops");
  } finally {
    await tabgate("stop").catch(() => undefined);
  }
  for (const [name, port] of Object.entries(ports)) {
    check(await isFree(port), `frees the port of ${name}`);
  }
};

const root = mkdtempSync(path.join(tmpdir(), "tabgate-smoke-"));
try {
  await run(root);
} finally {
  // Node may still be closing, and Windows keeps a running program from being deleted.
  rmSync(root, { force: true, maxRetries: 20, recursive: true, retryDelay: 250 });
}
