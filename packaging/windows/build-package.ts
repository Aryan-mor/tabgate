/** Builds the portable folder of tabgate, which is also what the installer installs. */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** The packages whose code is in the built files, by the workspace package that uses them. */
const BUNDLED = {
  "apps/control": ["react", "react-dom", "zod"],
  "apps/extension": ["clsx", "input-otp", "tailwind-merge"],
  "packages/bridge": ["image-size", "ws"],
} as const;
/** Stays outside the bundle, because it is a native module. */
const KEYRING = "@napi-rs/keyring";
const KEYRING_NATIVE = "@napi-rs/keyring-win32-x64-msvc";
const LICENSE_FILE = /^licen[cs]e/i;
const COMMAND = '@echo off\r\n"%~dp0node.exe" "%~dp0app\\tabgate.js" %*\r\n';

export const REPOSITORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

interface Dependency {
  folder: string;
  name: string;
}

export interface PackageSources {
  /** The built program, one file. */
  bridge: string;
  control: string;
  extension: string;
  keyring: Dependency[];
  /** License files by the name of what they cover. */
  licenses: Record<string, string>;
  node: string;
}

/** The folder of a package that a workspace package uses. */
const packageFolder = (from: string, name: string): string => {
  let folder = path.dirname(createRequire(from).resolve(name));
  while (path.dirname(folder) !== folder) {
    const manifest = path.join(folder, "package.json");
    if (existsSync(manifest) && readFileSync(manifest, "utf8").includes(`"name": "${name}"`)) {
      return folder;
    }
    folder = path.dirname(folder);
  }
  throw new Error(`The folder of ${name} was not found.`);
};

const licenseOf = ({ folder, name }: Dependency): [string, string] => {
  const file = readdirSync(folder).find((candidate) => LICENSE_FILE.test(candidate));
  if (!file) {
    throw new Error(`${name} has no license file.`);
  }
  return [name.replace("/", "-").replace("@", ""), path.join(folder, file)];
};

/** Where everything of a package is in a built repository. */
export const findSources = (node: string, nodeLicense: string): PackageSources => {
  const inRepository = (...parts: string[]): string => path.join(REPOSITORY, ...parts);
  const keyringFolder = packageFolder(inRepository("apps/bridge/package.json"), KEYRING);
  const native = packageFolder(path.join(keyringFolder, "package.json"), KEYRING_NATIVE);
  const keyring = [
    { folder: keyringFolder, name: KEYRING },
    { folder: native, name: KEYRING_NATIVE },
  ];
  const bundled = Object.entries(BUNDLED).flatMap(([workspace, names]) =>
    names.map((name) => ({
      folder: packageFolder(inRepository(workspace, "package.json"), name),
      name,
    })),
  );
  return {
    bridge: inRepository("apps/bridge/dist/tabgate.js"),
    control: inRepository("apps/control/dist"),
    extension: inRepository("apps/extension/dist"),
    keyring,
    licenses: {
      ...Object.fromEntries([...bundled, ...keyring.slice(0, 1)].map(licenseOf)),
      node: nodeLicense,
      "shadcn-admin": inRepository("apps/extension/LICENSE-shadcn-admin"),
      "shadcn-ui": inRepository("apps/extension/LICENSE-shadcn"),
      tabgate: inRepository("LICENSE"),
    },
    node,
  };
};

/** Copies the sources into an empty or new folder. Nothing that is there is deleted. */
export const writePackage = (sources: PackageSources, out: string): void => {
  if (existsSync(out) && readdirSync(out).length > 0) {
    throw new Error(`${out} is not empty.`);
  }
  const target = (...parts: string[]): string => path.join(out, ...parts);
  const copy = (from: string, ...to: string[]): void => {
    // Follows the links of pnpm, so the folder stands on its own.
    cpSync(from, target(...to), { dereference: true, recursive: true });
  };
  mkdirSync(target("licenses"), { recursive: true });
  copy(sources.node, "node.exe");
  copy(sources.bridge, "app", "tabgate.js");
  writeFileSync(target("app", "package.json"), '{ "type": "module" }\n');
  copy(sources.control, "app", "control");
  for (const { folder, name } of sources.keyring) {
    copy(folder, "app", "node_modules", name);
  }
  copy(sources.extension, "extension");
  for (const [name, file] of Object.entries(sources.licenses)) {
    copy(file, "licenses", `${name}.txt`);
  }
  writeFileSync(target("tabgate.cmd"), COMMAND);
};

/** The license that comes next to Node in its zip download. */
const defaultNodeLicense = (): string => path.join(path.dirname(process.execPath), "LICENSE");

const main = (): void => {
  const { values } = parseArgs({
    options: {
      "node-license": { default: defaultNodeLicense(), type: "string" },
      out: { type: "string" },
    },
  });
  if (!values.out) {
    throw new Error("Say where to build: --out <new folder>");
  }
  const wanted = readFileSync(path.join(REPOSITORY, ".nvmrc"), "utf8").trim().replace(/^v/, "");
  if (process.versions.node.split(".")[0] !== wanted.split(".")[0]) {
    throw new Error(`Build with Node ${wanted}, the version that goes into the package.`);
  }
  if (!existsSync(values["node-license"])) {
    throw new Error("Node's license was not found. Give it with --node-license <file>.");
  }
  writePackage(findSources(process.execPath, values["node-license"]), path.resolve(values.out));
  console.info(`Built ${path.resolve(values.out)}`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
