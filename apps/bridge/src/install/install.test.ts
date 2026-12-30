import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectInstallation } from "./installation";
import { packagePaths } from "./paths";
import { parseSchemeUrl } from "./url-scheme";

describe("tabgate:// addresses", () => {
  it.each([
    ["tabgate://open", "open"],
    ["tabgate://open/", "open"],
    ["tabgate://start", "start"],
  ])("takes %s", (url, action) => {
    expect(parseSchemeUrl(url)).toBe(action);
  });

  it.each([
    "tabgate://allow",
    "tabgate://open?code=K7QM",
    "tabgate://open/unlock",
    "tabgate://start#x",
    "https://open",
  ])("refuses %s", (url) => {
    expect(parseSchemeUrl(url)).toBeUndefined();
  });
});

describe("package paths", () => {
  it("finds the folders of a package", () => {
    const paths = packagePaths(path.join("base", "app", "tabgate.js"), () => true);
    expect(paths.controlFolder).toBe(path.join("base", "app", "control"));
    expect(paths.extensionFolder).toBe(path.join("base", "extension"));
    expect(paths.root).toBe("base");
  });

  it("finds the folders of a source checkout", () => {
    const script = path.join("apps", "bridge", "dist", "tabgate.js");
    const paths = packagePaths(script, (folder) => folder.endsWith("dist"));
    expect(paths.controlFolder).toBe(path.join("apps", "control", "dist"));
    expect(paths.extensionFolder).toBe(path.join("apps", "extension", "dist"));
  });
});

describe("installation", () => {
  const env = { LOCALAPPDATA: path.resolve("local") };
  const installed = path.join(env.LOCALAPPDATA, "Programs", "tabgate");

  it.each([
    [installed, true, "installed"],
    [path.resolve("elsewhere"), true, "portable"],
    [installed, false, "source"],
  ] as const)("tells what is in %s", (root, isPackaged, kind) => {
    const found = detectInstallation({ env, exists: () => isPackaged, platform: "win32", root });
    expect(found).toBe(kind);
  });
});
