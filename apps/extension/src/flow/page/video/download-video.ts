import type { VideoFile } from "@packages/protocol/files";
import { MAX_VIDEO_BYTES } from "@packages/protocol/limits";
import { findOne, pause, waitFor } from "../../../page/dom";
import { PageProblem } from "../../../page/page-problem";
import { leavePictureView } from "../picture-view";
import { SELECTORS, TEXTS } from "../selectors";

const LOAD_TIMEOUT_MS = 60_000;

const KEPT = "The video is made and stays in the Flow project, where you can download it.";

const problem = (what: string): PageProblem => new PageProblem(`${what} ${KEPT}`, false, null);

const playedAddress = (): string | undefined => {
  const video = findOne(SELECTORS.editorVideo);
  if (!(video instanceof HTMLVideoElement) || !URL.canParse(video.currentSrc)) {
    return undefined;
  }
  const { hostname, protocol } = new URL(video.currentSrc);
  return protocol === "https:" && hostname === TEXTS.videoHost ? video.currentSrc : undefined;
};

/** Opens the video of the tile, whose player has the address of the mp4, and reads it. */
export const downloadVideo = async (tile: HTMLElement, signal: AbortSignal): Promise<VideoFile> => {
  await pause(signal);
  const thumbnail = findOne(SELECTORS.videoThumbnail, tile);
  thumbnail?.click();
  const address = await waitFor(playedAddress, LOAD_TIMEOUT_MS, signal);
  if (!address) {
    throw problem("tabgate could not open the finished video.");
  }
  // Without cookies, because the file server does not let them through.
  const response = await fetch(address, { credentials: "omit", signal });
  if (!response.ok) {
    throw problem(`Flow answered ${response.status} for the video file.`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_VIDEO_BYTES) {
    throw problem("The video file is empty or too large.");
  }
  await leavePictureView(signal);
  return { bytes, mediaType: "video/mp4" };
};
