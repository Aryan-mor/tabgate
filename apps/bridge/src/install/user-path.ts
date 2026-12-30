import { existsSync } from "node:fs";
import path from "node:path";
import type { RunProgram } from "../run-program";

/** The entry of one folder in the `Path` of this user. */
export interface UserPath {
  /** False when the folder was there already. */
  add: () => Promise<boolean>;
  /** False when the folder was not there. */
  remove: () => Promise<boolean>;
}

interface UserPathOptions {
  exists?: ((file: string) => boolean) | undefined;
  /** The folder of `tabgate.cmd`. */
  folder: string;
  platform?: NodeJS.Platform | undefined;
  run: RunProgram;
  systemRoot?: string | undefined;
}

interface Saved {
  /** How the registry keeps the value. It stays as it was. */
  kind: "ExpandString" | "String";
  value: string;
}

const KEY = "[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment'";

// Not expanded, so that entries such as %USERPROFILE%\bin are saved again as they are.
const READ = [
  "$ErrorActionPreference = 'Stop'",
  `$key = ${KEY})`,
  "$value = $key.GetValue('Path', $null, 'DoNotExpandEnvironmentNames')",
  "if ($null -ne $value) { '{0} {1}' -f $key.GetValueKind('Path'), [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($value)) }",
].join("; ");

// The text travels as base64, so no character of it is read as a command or lost in a code page.
const writeScript = ({ kind, value }: Saved): string =>
  [
    "$ErrorActionPreference = 'Stop'",
    `$value = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(value).toString("base64")}'))`,
    `$key = ${KEY}, $true)`,
    `$key.SetValue('Path', $value, '${kind}')`,
    // Removing a variable that does not exist tells open programs that the environment changed.
    "[Environment]::SetEnvironmentVariable('TABGATE_PATH_CHANGED', $null, 'User')",
  ].join("; ");

const SAVED = /^(ExpandString|String) ([A-Za-z0-9+/]*={0,2})$/;

/** Throws on anything unexpected, so that a `Path` that was not understood is never replaced. */
const parseSaved = (output: string): Saved => {
  const text = output.trim();
  if (text === "") {
    return { kind: "ExpandString", value: "" };
  }
  const [, kind, encoded] = SAVED.exec(text) ?? [];
  if ((kind !== "ExpandString" && kind !== "String") || encoded === undefined) {
    throw new Error("Your PATH could not be read, so it was not changed.");
  }
  return { kind, value: Buffer.from(encoded, "base64").toString("utf8") };
};

const normalized = (entry: string): string =>
  entry.replaceAll('"', "").replace(/\\+$/, "").toLowerCase();

const isSame = (entry: string, folder: string): boolean => normalized(entry) === normalized(folder);

/** The new `Path`, or undefined when the folder is there already. */
export const addEntry = (value: string, folder: string): string | undefined => {
  if (value.split(";").some((entry) => isSame(entry, folder))) {
    return undefined;
  }
  const before = value.replace(/;+$/, "");
  return before === "" ? folder : `${before};${folder}`;
};

/** The new `Path`, or undefined when the folder is not there. */
export const removeEntry = (value: string, folder: string): string | undefined => {
  const entries = value.split(";");
  const others = entries.filter((entry) => !isSame(entry, folder));
  return others.length < entries.length ? others.join(";") : undefined;
};

export const createUserPath = ({
  exists = existsSync,
  folder,
  platform = process.platform,
  run,
  systemRoot = process.env.SystemRoot ?? String.raw`C:\Windows`,
}: UserPathOptions): UserPath => {
  const powershell = path.win32.join(systemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const execute = (script: string): Promise<string> =>
    run(powershell, ["-NoProfile", "-NonInteractive", "-Command", script]);

  const change = async (edit: typeof addEntry): Promise<boolean> => {
    if (platform !== "win32") {
      throw new Error("Only the PATH of Windows can be changed.");
    }
    const saved = parseSaved(await execute(READ));
    const value = edit(saved.value, folder);
    if (value === undefined) {
      return false;
    }
    await execute(writeScript({ ...saved, value }));
    return true;
  };

  return {
    add: async () => {
      if (!exists(path.join(folder, "tabgate.cmd"))) {
        throw new Error("This copy has no tabgate.cmd. Only a packaged tabgate goes on the PATH.");
      }
      return change(addEntry);
    },
    remove: () => change(removeEntry),
  };
};
