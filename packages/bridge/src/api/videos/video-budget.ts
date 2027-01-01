import { ApiError } from "../api-error";

export const DEFAULT_MAX_VIDEOS = 10;

/** How many videos one run of the program may pay for. Only the host sets the limit. */
export interface VideoBudget {
  /** Throws when no video may be made any more. */
  check: () => void;
  /** Counts one video. Call what it returns only when Flow's button was certainly not pressed. */
  claim: () => () => void;
  limit: () => number;
  used: () => number;
}

export const createVideoBudget = (
  readLimit: () => number = () => DEFAULT_MAX_VIDEOS,
): VideoBudget => {
  let used = 0;
  const check = (): void => {
    const limit = readLimit();
    if (used >= limit) {
      throw new ApiError(
        "video_limit",
        `The limit of ${limit} videos for this run of the program is reached. Only the person can change it. Nothing was sent.`,
      );
    }
  };
  return {
    check,
    claim: () => {
      check();
      used += 1;
      let isGivenBack = false;
      return () => {
        used -= isGivenBack ? 0 : 1;
        isGivenBack = true;
      };
    },
    limit: readLimit,
    used: () => used,
  };
};
