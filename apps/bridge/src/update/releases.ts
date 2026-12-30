import { z } from "zod";
import { isVersion } from "./version";

export const REPO_URL = "https://api.github.com/repos/Aryan-mor/tabgate";
export const LATEST_RELEASE_URL = `${REPO_URL}/releases/latest`;
const DOWNLOAD_PREFIX = "https://github.com/Aryan-mor/tabgate/releases/download/";
/** Names the program and nothing about the person. */
const HEADERS = { "User-Agent": "tabgate" };
const TIMEOUT_MS = 30_000;
export const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const assetSchema = z.object({
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API of GitHub
  browser_download_url: z.string().startsWith(DOWNLOAD_PREFIX),
  name: z.string(),
});

const releaseSchema = z.object({
  assets: z.array(assetSchema),
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API of GitHub
  tag_name: z.string().refine(isVersion, "Not a version."),
});

export interface Release {
  /** The address of a file of the release, by its name. */
  assets: ReadonlyMap<string, string>;
  version: string;
}

export const download = async (
  fetcher: Fetch,
  url: string,
  timeoutMs: number = TIMEOUT_MS,
): Promise<Response> => {
  const response = await fetcher(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status}.`);
  }
  return response;
};

/** Whether the repository itself answers, as opposed to a release of it. */
const repoIsReachable = async (fetcher: Fetch): Promise<boolean> => {
  try {
    const response = await fetcher(REPO_URL, {
      headers: HEADERS,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
};

/**
 * `null` means the repository exists but has no published release yet, which is not an error.
 * GitHub answers 404 for that case and for a missing or private repository alike, so a 404 is
 * only treated as "no release" once the repository itself is confirmed reachable.
 */
export const fetchLatestRelease = async (fetcher: Fetch): Promise<Release | null> => {
  const response = await fetcher(LATEST_RELEASE_URL, {
    headers: HEADERS,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404 && (await repoIsReachable(fetcher))) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status}.`);
  }
  const release = releaseSchema.parse(await response.json());
  return {
    assets: new Map(release.assets.map((asset) => [asset.name, asset.browser_download_url])),
    version: release.tag_name.replace(/^v/, ""),
  };
};
