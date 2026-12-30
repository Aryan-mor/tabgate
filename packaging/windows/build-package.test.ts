import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { REPOSITORY, writePackage, type PackageSources } from "./build-package";

let folder: string;
let sources: PackageSources;

const file = (...parts: string[]): string => {
  const full = path.join(folder, "sources", ...parts);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, parts.join("/"));
  return full;
};

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "tabgate-package-test-"));
  sources = {
    bridge: file("tabgate.js"),
    control: path.dirname(file("control", "index.html")),
    extension: path.dirname(file("extension", "manifest.json")),
    keyring: [{ folder: path.dirname(file("keyring", "index.js")), name: "@napi-rs/keyring" }],
    licenses: { node: file("LICENSE") },
    node: file("node.exe"),
  };
});

afterEach(() => {
  rmSync(folder, { force: true, recursive: true });
});

describe("portable folder", () => {
  it("has the layout that the program and the installer expect", () => {
    const out = path.join(folder, "out");
    writePackage(sources, out);
    const files = readdirSync(out, { encoding: "utf8", recursive: true })
      .map((name) => name.replaceAll("\\", "/"))
      .filter((name) => path.extname(name) !== "");
    expect(files.toSorted()).toEqual([
      "app/control/index.html",
      "app/node_modules/@napi-rs/keyring/index.js",
      "app/package.json",
      "app/tabgate.js",
      "extension/manifest.json",
      "licenses/node.txt",
      "node.exe",
      "tabgate.cmd",
    ]);
    expect(readFileSync(path.join(out, "tabgate.cmd"), "utf8")).toContain(
      String.raw`app\tabgate.js`,
    );
  });

  it("does not build over a folder that holds something", () => {
    expect(() => {
      writePackage(sources, path.join(folder, "sources"));
    }).toThrow("not empty");
  });
});

const read = (name: string): string => readFileSync(path.join(REPOSITORY, name), "utf8");

describe("release", () => {
  it("has one version everywhere", () => {
    const versionOf = (name: string): unknown => /"version": "([^"]+)"/.exec(read(name))?.[1];
    const files = [
      "apps/control/package.json",
      "apps/extension/package.json",
      "apps/extension/public/manifest.json",
      "docs/examples/package.json",
      "packages/bridge/package.json",
      "packages/control-api/package.json",
      "packages/protocol/package.json",
      "packaging/windows/package.json",
    ];
    const version = versionOf("apps/bridge/package.json");
    expect(files.map(versionOf)).toEqual(files.map(() => version));
    expect(read("CHANGELOG.md")).toContain(`## ${String(version)}`);
  });

  it("puts the installed copy on the PATH and takes it off again", () => {
    const script = read("packaging/windows/tabgate.nsi");
    const [install = "", uninstall = ""] = script.split('Section "Uninstall"');
    expect(install).toContain(String.raw`app\tabgate.js" path add`);
    expect(uninstall).toContain(String.raw`app\tabgate.js" path remove`);
  });
});
