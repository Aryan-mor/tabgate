import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Installation } from "../install/installation";
import { verifyChecksum } from "./checksum";
import { LATEST_RELEASE_URL, REPO_URL, type Fetch } from "./releases";
import { createUpdateFile } from "./update-file";
import { CHECK_INTERVAL_MS, createUpdates, installerName } from "./updates";
import { compareVersions } from "./version";

const DOWNLOADS = "https://github.com/Aryan-mor/tabgate/releases/download/v0.3.0";
const NAME = installerName("0.3.0");
const INSTALLER = "the installer";
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** A stand-in for GitHub with one release. */
const github = (installer = INSTALLER, tag = "v0.3.0"): Fetch => {
  const assets = [NAME, "SHA256SUMS"].map((name) => ({
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the name of GitHub
    browser_download_url: `${DOWNLOADS}/${name}`,
    name,
  }));
  const answers: Record<string, string> = {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the name of GitHub
    [LATEST_RELEASE_URL]: JSON.stringify({ assets, tag_name: tag }),
    [`${DOWNLOADS}/SHA256SUMS`]: `${sha256(INSTALLER)}  ${NAME}\n`,
    [`${DOWNLOADS}/${NAME}`]: installer,
  };
  return (url) => Promise.resolve(new Response(answers[url] ?? "", { status: 200 }));
};

let folder: string;
const launch = vi.fn((_file: string, _args: readonly string[]) =>
  Promise.resolve({ hasExited: () => false }),
);
let time = 0;

const updates = (fetcher: Fetch = github(), installation: Installation = "installed") =>
  createUpdates({
    clock: () => time,
    current: "0.2.0",
    downloadRoot: folder,
    fetcher,
    file: createUpdateFile(path.join(folder, "updates.json")),
    installation,
    launch,
  });

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "tabgate-update-test-"));
  time = CHECK_INTERVAL_MS;
  launch.mockClear();
});

afterEach(() => {
  rmSync(folder, { force: true, recursive: true });
});

describe("versions", () => {
  it.each([
    ["0.10.0", "0.9.9", 1],
    ["v1.0.0", "1.0.0", 0],
    ["1.0.0-rc.1", "1.0.0", -1],
    ["1.0.0-rc.10", "1.0.0-rc.9", 1],
  ])("compares %s with %s", (left, right, sign) => {
    expect(Math.sign(compareVersions(left, right))).toBe(sign);
  });
});

describe("checksums", () => {
  it("takes only the listed hash of the named file", () => {
    const list = `${sha256("a")} *file.exe\n`;
    const verify = (name: string, text: string) => () => {
      verifyChecksum(list, name, Buffer.from(text));
    };
    expect(verify("file.exe", "a")).not.toThrow();
    expect(verify("other.exe", "a")).toThrow("no checksum");
    expect(verify("file.exe", "b")).toThrow("damaged");
  });
});

describe("updates", () => {
  it("finds a newer version", async () => {
    const found = updates();
    await found.check();
    expect(found.view()).toMatchObject({ available: "0.3.0", canInstall: true, problem: null });
  });

  it("says nothing for the same version and reports a failed check", async () => {
    const same = updates(github(INSTALLER, "v0.2.0"));
    await same.check();
    expect(same.view().available).toBeNull();
    const broken = updates(() => Promise.resolve(new Response("", { status: 500 })));
    await broken.check();
    expect(broken.view().problem).toContain("500");
  });

  it("reports no update, not a problem, when the repository has no release yet", async () => {
    const answers: Record<string, number> = { [LATEST_RELEASE_URL]: 404, [REPO_URL]: 200 };
    const fetcher: Fetch = (url) => Promise.resolve(new Response("", { status: answers[url] }));
    const noRelease = updates(fetcher);
    await noRelease.check();
    expect(noRelease.view()).toMatchObject({ available: null, problem: null });
  });

  it("reports a problem when the repository itself cannot be reached", async () => {
    const fetcher: Fetch = () => Promise.resolve(new Response("", { status: 404 }));
    const missingRepo = updates(fetcher);
    await missingRepo.check();
    expect(missingRepo.view().problem).toContain("404");
  });

  it("checks once a day, unless turned off", async () => {
    const fetcher = vi.fn(github());
    const daily = updates(fetcher);
    await daily.checkIfDue();
    await daily.checkIfDue();
    expect(fetcher).toHaveBeenCalledOnce();
    daily.setAutomatic(false);
    time += CHECK_INTERVAL_MS;
    await daily.checkIfDue();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("starts the installer when the checksum fits", async () => {
    await updates().install();
    const [file] = launch.mock.calls[0] ?? [""];
    expect(path.basename(file)).toBe(NAME);
    expect(readFileSync(file, "utf8")).toBe(INSTALLER);
  });

  it("installs nothing when the checksum does not fit", async () => {
    await expect(updates(github("another file")).install()).rejects.toThrow("damaged");
    expect(launch).not.toHaveBeenCalled();
    expect(readdirSync(folder)).toEqual(["updates.json"]);
  });

  it("refuses to install when the repository has no release yet", async () => {
    const answers: Record<string, number> = { [LATEST_RELEASE_URL]: 404, [REPO_URL]: 200 };
    const fetcher: Fetch = (url) => Promise.resolve(new Response("", { status: answers[url] }));
    await expect(updates(fetcher).install()).rejects.toThrow("newest version");
    expect(launch).not.toHaveBeenCalled();
  });

  it("leaves a copy that was not installed alone", async () => {
    await expect(updates(github(), "portable").install()).rejects.toThrow("Download");
    expect(launch).not.toHaveBeenCalled();
  });

  it("tells when an update changed the extension", () => {
    const noted = updates();
    noted.noteExtension("0.1.0");
    expect(noted.view().isExtensionChanged).toBe(false);
    noted.noteExtension("0.2.0");
    expect(noted.view().isExtensionChanged).toBe(true);
    noted.dismissExtensionNotice();
    expect(noted.view().isExtensionChanged).toBe(false);
  });
});
