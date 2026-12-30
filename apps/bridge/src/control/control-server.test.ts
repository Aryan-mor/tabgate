import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testCall, type TestCall } from "@packages/bridge/api/test-call";
import { viewSchema } from "@packages/control-api/view";
import { createReport } from "../console/report";
import type { Bridge } from "../open-bridge";
import { createTestProgram, type TestProgram } from "../test-bridge";

const VERIFIER = "a verifier that only the app knows";
const challenge = createHash("sha256").update(VERIFIER).digest("hex");

let program: TestProgram;
let bridge: Bridge;

beforeEach(async () => {
  program = createTestProgram();
  mkdirSync(program.pageFolder);
  program.writePage("index.html", "<!doctype html>page");
  bridge = await program.open();
});

afterEach(async () => {
  await program.close();
});

const call = (path: string, options?: TestCall) => testCall(bridge.control.port, path, options);
const origin = (): string => `http://127.0.0.1:${bridge.control.port}`;

/** A page that was opened with a ticket, as the browser would call. */
const openPage = async () => {
  await bridge.control.showPage(true);
  const ticket = new URL(program.opened.at(-1) ?? "").hash.replace("#ticket=", "");
  const start = () =>
    call("/control/session", {
      body: { ticket },
      headers: { origin: origin() },
      method: "POST",
    });
  const answer = await start();
  const { token } = answer.body as { token: string };
  const send = (path: string, options: TestCall = {}) =>
    call(path, { ...options, headers: { origin: origin(), ...options.headers }, key: token });
  return { send, start, token };
};

const view = async (key: string) => viewSchema.parse((await call("/control/state", { key })).body);

const apiPort = (): number => bridge.api.port() ?? 0;

const askToConnect = () =>
  testCall(apiPort(), "/tabgate/v1/connect", {
    body: { challenge, name: "Test app" },
    method: "POST",
  });

describe("control server security", () => {
  it("serves the page with headers that keep other sites out", async () => {
    const response = await fetch(`${origin()}/`);
    expect(await response.text()).toContain("page");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'self'; frame-ancestors 'none'",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("gives nothing without a ticket or token", async () => {
    expect((await call("/control/state")).status).toBe(401);
    expect((await call("/control/state", { key: "guess" })).status).toBe(401);
    expect((await call("/control/shutdown", { method: "POST" })).status).toBe(401);
    expect(program.shutdown).not.toHaveBeenCalled();
  });

  it.each([
    ["a foreign Origin", { origin: "https://example.com" }],
    ["another port of this computer", { origin: "http://127.0.0.1:1" }],
    ["a wrong Host", { host: "example.com" }],
    ["a cross-site request", { "sec-fetch-site": "cross-site" }],
    ["a same-site request", { "sec-fetch-site": "same-site" }],
  ])("refuses %s, also with the token", async (_, headers) => {
    const key = (await program.stores.controlStore.read()) ?? "";
    const answer = await call("/control/state", { headers, key });
    expect(answer.status).toBe(403);
  });

  it("takes a ticket once", async () => {
    const page = await openPage();
    expect(page.token).toBeDefined();
    expect((await page.start()).status).toBe(401);
  });

  it("takes changes of a page only with its Origin", async () => {
    const page = await openPage();
    const answer = await call("/control/shutdown", { key: page.token, method: "POST" });
    expect(answer.status).toBe(403);
    expect(program.shutdown).not.toHaveBeenCalled();
  });

  it("takes the token of the commands only without an Origin", async () => {
    const key = (await program.stores.controlStore.read()) ?? "";
    const answer = await call("/control/shutdown", {
      headers: { origin: origin() },
      key,
      method: "POST",
    });
    expect(answer.status).toBe(401);
    await call("/control/shutdown", { key, method: "POST" });
    await vi.waitFor(() => {
      expect(program.shutdown).toHaveBeenCalledOnce();
    });
  });
});

describe("control of the program", () => {
  it("opens the page for a connection request and allows it", async () => {
    const asked = await askToConnect();
    expect(asked.status).toBe(201);
    expect(program.opened).toHaveLength(1);
    const { code, id } = asked.body as { code: string; id: string };
    const page = await openPage();
    expect((await view(page.token)).request).toMatchObject({ code, name: "Test app" });

    const allowed = await page.send("/control/connect/allow", {
      body: { code },
      method: "POST",
    });
    expect(allowed.status).toBe(200);
    const redeemed = await testCall(apiPort(), `/tabgate/v1/connect/${id}/redeem`, {
      body: { verifier: VERIFIER },
      method: "POST",
    });
    expect(redeemed.body).toMatchObject({ permissions: [] });
    const [app] = (await view(page.token)).apps;
    expect(app?.name).toBe("Test app");

    await page.send(`/control/apps/${app?.id ?? ""}`, { method: "DELETE" });
    expect(bridge.apps.list()).toEqual([]);
  });

  it("denies a request, and only an open one", async () => {
    const { code } = (await askToConnect()).body as { code: string };
    const page = await openPage();
    const deny = () => page.send("/control/connect/deny", { body: { code }, method: "POST" });
    expect((await deny()).status).toBe(200);
    expect((await deny()).status).toBe(404);
  });

  it("unlocks only the warning that was seen", async () => {
    bridge.warnings.lock("flow", "Unusual activity.");
    const page = await openPage();
    const unlock = (warningId: string) =>
      page.send("/control/warnings/flow/unlock", { body: { warningId }, method: "POST" });
    expect((await unlock("older")).status).toBe(409);
    expect(bridge.warnings.read("flow")).toBeDefined();
    const [warning] = (await view(page.token)).warnings;
    expect((await unlock(warning?.id ?? "")).status).toBe(200);
    expect(bridge.warnings.read("flow")).toBeUndefined();
  });

  it("lets neither a command nor a program lift a warning", async () => {
    bridge.warnings.lock("flow", "Unusual activity.");
    const warningId = bridge.warnings.find("flow")?.id ?? "";
    const lift = (key: string, headers?: Record<string, string>) =>
      call("/control/warnings/flow/unlock", {
        body: { warningId },
        key,
        method: "POST",
        ...(headers && { headers }),
      });
    const cliToken = (await program.stores.controlStore.read()) ?? "";
    expect((await lift(cliToken)).status).toBe(403);
    const setupKey = (await program.stores.tokenStore.read()) ?? "";
    for (const key of [bridge.apps.add("Test app", []).key, setupKey]) {
      expect((await lift(key)).status).toBe(401);
      expect((await lift(key, { origin: origin() })).status).toBe(401);
    }
    expect(bridge.warnings.read("flow")).toBe("Unusual activity.");
  });

  it("saves accounts, gives a pairing code and switches autostart", async () => {
    const page = await openPage();
    await page.send("/control/accounts", {
      body: { accounts: ["someone@example.com"] },
      method: "PUT",
    });
    expect(bridge.accounts.read()).toEqual(["someone@example.com"]);
    const paired = await page.send("/control/pair", { method: "POST" });
    expect(paired.body).toHaveProperty("code");
    const switched = await page.send("/control/autostart", { body: { isOn: true }, method: "PUT" });
    expect(switched.body).toEqual({ state: "on" });
  });

  it("writes no key, verifier or ticket to the log", async () => {
    const lines: string[] = [];
    await bridge.close();
    bridge = await program.open({ report: createReport((line) => lines.push(line)) });
    const { code, id } = (await askToConnect()).body as { code: string; id: string };
    bridge.connectRequests.allow(code);
    const redeemed = await testCall(apiPort(), `/tabgate/v1/connect/${id}/redeem`, {
      body: { verifier: VERIFIER },
      method: "POST",
    });
    const { key } = redeemed.body as { key: string };
    const page = await openPage();
    const log = lines.join("\n");
    expect(log).toContain(code);
    const secrets = [
      key,
      VERIFIER,
      page.token,
      await program.stores.tokenStore.read(),
      await program.stores.controlStore.read(),
      await program.stores.masterKeyStore.read(),
      ...program.opened.map((url) => new URL(url).hash),
    ];
    for (const secret of secrets) {
      expect(secret).toBeTruthy();
      expect(log).not.toContain(secret);
    }
  });

  it("shows no key in the state", async () => {
    const { key } = bridge.apps.add("Test app", []);
    const page = await openPage();
    const body = JSON.stringify((await page.send("/control/state")).body);
    expect(body).not.toContain(key);
    expect(body).not.toContain(await program.stores.tokenStore.read());
  });
});
