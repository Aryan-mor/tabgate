import { describe, expect, it } from "vitest";
import type { RunProgram } from "../run-program";
import { createAutostart, RUN_KEY } from "./autostart";

/** A stand-in for `reg.exe` with one value. */
const fakeRegistry = () => {
  let value: string | undefined;
  const calls: string[][] = [];
  const run: RunProgram = (file, args) => {
    calls.push([file, ...args]);
    const [action] = args;
    if (action === "add") {
      value = args[args.indexOf("/d") + 1];
    } else if (value === undefined) {
      return Promise.reject(Object.assign(new Error("Not found."), { code: 1 }));
    } else if (action === "delete") {
      value = undefined;
    }
    return Promise.resolve("");
  };
  return { calls, run, value: () => value };
};

const options = {
  nodePath: String.raw`C:\Program Files\tabgate\node.exe`,
  platform: "win32" as const,
  scriptPath: String.raw`C:\Program Files\tabgate\app\tabgate.js`,
  systemRoot: String.raw`C:\Windows`,
};

describe("autostart", () => {
  it("writes and removes one value of the Run key", async () => {
    const registry = fakeRegistry();
    const autostart = createAutostart({ ...options, run: registry.run });
    expect(await autostart.status()).toBe("off");
    await autostart.enable();
    expect(await autostart.status()).toBe("on");
    expect(registry.value()).toBe(
      String.raw`"C:\Windows\System32\conhost.exe" --headless "C:\Program Files\tabgate\node.exe" "C:\Program Files\tabgate\app\tabgate.js" serve`,
    );
    expect(registry.calls.every((call) => call.includes(RUN_KEY))).toBe(true);
    await autostart.disable();
    expect(await autostart.status()).toBe("off");
  });

  it("does nothing when it is already off", async () => {
    const registry = fakeRegistry();
    await createAutostart({ ...options, run: registry.run }).disable();
    expect(registry.calls.map(([, action]) => action)).toEqual(["query"]);
  });

  it("does not take another failure for off", async () => {
    const run: RunProgram = () => Promise.reject(new Error("Access is denied."));
    await expect(createAutostart({ ...options, run }).status()).rejects.toThrow("denied");
  });

  it("runs nothing on another system", async () => {
    const registry = fakeRegistry();
    const autostart = createAutostart({ ...options, platform: "linux", run: registry.run });
    expect(await autostart.status()).toBe("unsupported");
    await expect(autostart.enable()).rejects.toThrow("Windows");
    expect(registry.calls).toEqual([]);
  });
});
