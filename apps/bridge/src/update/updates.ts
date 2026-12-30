import { mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { toProblem } from "@packages/bridge/problem";
import type { UpdateView } from "@packages/control-api/view";
import type { Installation } from "../install/installation";
import type { LaunchProgram } from "../run-program";
import { CHECKSUMS_NAME, verifyChecksum } from "./checksum";
import {
  download,
  DOWNLOAD_TIMEOUT_MS,
  fetchLatestRelease,
  type Fetch,
  type Release,
} from "./releases";
import type { UpdateFile } from "./update-file";
import { compareVersions } from "./version";

export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const installerName = (version: string): string => `tabgate-Setup-${version}.exe`;

export interface Updates {
  check: () => Promise<void>;
  /** The daily check, unless the person turned it off. */
  checkIfDue: () => Promise<void>;
  dismissExtensionNotice: () => void;
  /** Downloads, verifies and starts the installer of the newest version. */
  install: () => Promise<void>;
  /** Remembers the extension of this copy, to tell when an update changed it. */
  noteExtension: (version: string | undefined) => void;
  setAutomatic: (checkAutomatically: boolean) => void;
  view: () => UpdateView;
}

export interface UpdateOptions {
  clock?: (() => number) | undefined;
  current: string;
  /** Where a new empty folder for each download is made. */
  downloadRoot: string;
  fetcher: Fetch;
  file: UpdateFile;
  installation: Installation;
  launch: LaunchProgram;
}

const assetUrl = ({ assets }: Release, name: string): string => {
  const url = assets.get(name);
  if (!url) {
    throw new Error(`The release has no ${name}. Nothing was installed.`);
  }
  return url;
};

/** Writes the installer of a release into a new folder, only when its checksum fits. */
const downloadInstaller = async (
  fetcher: Fetch,
  release: Release,
  downloadRoot: string,
): Promise<string> => {
  const name = installerName(release.version);
  const sums = await download(fetcher, assetUrl(release, CHECKSUMS_NAME));
  const installer = await download(fetcher, assetUrl(release, name), DOWNLOAD_TIMEOUT_MS);
  const bytes = new Uint8Array(await installer.arrayBuffer());
  verifyChecksum(await sums.text(), name, bytes);
  const target = path.join(await mkdtemp(path.join(downloadRoot, "tabgate-update-")), name);
  await writeFile(target, bytes);
  return target;
};

export const createUpdates = ({
  clock = Date.now,
  current,
  downloadRoot,
  fetcher,
  file,
  installation,
  launch,
}: UpdateOptions): Updates => {
  let problem: string | null = null;

  const newer = (version: string | null): string | null =>
    version !== null && compareVersions(version, current) > 0 ? version : null;

  /** `null` when the repository has no published release yet; not an error. */
  const look = async (): Promise<Release | null> => {
    file.write({ checkedAt: Math.floor(clock() / 1000) });
    const release = await fetchLatestRelease(fetcher);
    file.write({ available: release ? newer(release.version) : null });
    problem = null;
    return release;
  };

  const check = async (): Promise<void> => {
    try {
      await look();
    } catch (error) {
      problem = `The check for updates failed. ${toProblem(error).problem}`;
    }
  };

  return {
    check,
    checkIfDue: async () => {
      const { checkAutomatically, checkedAt } = file.read();
      const isDue = checkedAt === null || clock() - checkedAt * 1000 >= CHECK_INTERVAL_MS;
      if (checkAutomatically && isDue) {
        await check();
      }
    },
    dismissExtensionNotice: () => {
      file.write({ isExtensionChanged: false });
    },
    install: async () => {
      if (installation !== "installed") {
        throw new Error("This copy was not installed. Download the new version from GitHub.");
      }
      const release = await look();
      if (!release || !newer(release.version)) {
        throw new Error("This is the newest version.");
      }
      await launch(await downloadInstaller(fetcher, release, downloadRoot), []);
    },
    noteExtension: (version) => {
      const { extensionVersion } = file.read();
      if (version && version !== extensionVersion) {
        file.write({
          extensionVersion: version,
          ...(extensionVersion !== null && { isExtensionChanged: true }),
        });
      }
    },
    setAutomatic: (checkAutomatically) => {
      file.write({ checkAutomatically });
    },
    view: () => {
      const { available, checkAutomatically, checkedAt, isExtensionChanged } = file.read();
      return {
        available: newer(available),
        canInstall: installation === "installed",
        checkAutomatically,
        checkedAt,
        isExtensionChanged,
        problem,
      };
    },
  };
};
