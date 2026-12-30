import { z } from "zod";
import { isVersion } from "./version";

export const LATEST_RELEASE_URL = "https://api.github.com/repos/Aryan-mor/tabgate/releases/latest";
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

export const fetchLatestRelease = async (fetcher: Fetch): Promise<Release> => {
  const response = await download(fetcher, LATEST_RELEASE_URL);
  const release = releaseSchema.parse(await response.json());
  return {
    assets: new Map(release.assets.map((asset) => [asset.name, asset.browser_download_url])),
    version: release.tag_name.replace(/^v/, ""),
  };
};
