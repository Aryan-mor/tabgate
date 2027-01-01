import { findAll, findOne } from "../../../page/dom";
import { readNoticeWarning } from "../../../page/notice-warning";
import { asPlainWarning } from "../../../page/page-problem";
import { pictureId } from "../picture-url";
import { SELECTORS } from "../selectors";
import { newestTile, referencePictureIds, scrollToNewest } from "../tiles";
import { errorTextOf, toFlowProblem, type ToastWatch } from "./flow-says";
import type { VideoView } from "./wait-for-video";

const thumbnailIds = (root: ParentNode): string[] =>
  findAll(SELECTORS.videoThumbnail, root)
    .filter((image) => image instanceof HTMLImageElement)
    .map(({ src }) => pictureId(src));

const countPending = (): number => findAll(SELECTORS.pendingTile).length;

const failedTile = (references: ReadonlySet<string>): HTMLElement | undefined => {
  const tile = newestTile(references);
  return tile && findOne(SELECTORS.errorTile, tile) ? tile : undefined;
};

/**
 * Looks at the project from right before the button is pressed, so that an older video or failure
 * is never taken for the new one. `wasPressed` tells what the click listener saw.
 */
export const watchVideo = (
  toasts: ToastWatch,
  wasPressed: () => boolean,
): VideoView<HTMLElement> => {
  scrollToNewest();
  // Taken before the press, while the frames are still in the prompt box.
  const frames = referencePictureIds();
  const videosBefore = new Set(thumbnailIds(document));
  const failedBefore = failedTile(frames);
  const pendingBefore = countPending();
  let hasStarted = false;

  const seeStart = (): boolean => {
    hasStarted ||= wasPressed() || countPending() > pendingBefore;
    return hasStarted;
  };

  const findVideo = (): HTMLElement | undefined => {
    const tile = newestTile(frames);
    const isNew = tile && thumbnailIds(tile).some((id) => !videosBefore.has(id));
    return isNew ? tile : undefined;
  };

  /** Throws when Flow says that it made none. */
  const judge = (): HTMLElement | undefined => {
    const warning = readNoticeWarning("Flow", SELECTORS.notice);
    if (warning) {
      throw warning;
    }
    toasts.check();
    const failed = failedTile(frames);
    if (seeStart() && failed && failed !== failedBefore) {
      const problem = toFlowProblem(errorTextOf(failed), "failed");
      if (problem) {
        throw problem;
      }
    }
    return findVideo();
  };

  return {
    finished: () => {
      try {
        return judge();
      } catch (error) {
        // While Flow still shows a video in the making, it may be the one that was asked for.
        throw countPending() > pendingBefore ? asPlainWarning(error) : error;
      }
    },
    hasStarted: seeStart,
    notes: toasts.others,
  };
};
