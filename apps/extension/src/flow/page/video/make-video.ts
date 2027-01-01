import type { PictureFile, VideoFile } from "@packages/protocol/files";
import type { VideoRequest, VideoStep } from "@packages/protocol/videos";
import { pause } from "../../../page/dom";
import { asPlainWarning } from "../../../page/page-problem";
import { createClickLearner, type ClickLearner } from "../../../recipes/learn-click";
import { sendRecipeRecord } from "../../../recipes/recipe-messages";
import { clearComposer, turnAgentOff, writePrompt } from "../composer";
import { activePromptBox } from "../find-button";
import { listenForStart } from "../listen-for-start";
import { leavePictureView } from "../picture-view";
import { flowGeneratePageState } from "../press-button";
import { SELECTORS } from "../selectors";
import { scrollToNewest } from "../tiles";
import { downloadVideo } from "./download-video";
import { watchToasts } from "./flow-says";
import { pressOnce } from "./press-once";
import { addFrames, checkVideoComposer } from "./video-composer";
import { applyVideoSettings, checkVideoSummary } from "./video-settings";
import { watchVideo } from "./video-view";
import { waitForVideo } from "./wait-for-video";

interface MakeVideoOptions {
  /** Called right before the video is started. */
  commit: () => void;
  frames: readonly PictureFile[];
  onStep: (step: VideoStep, credits?: number) => void;
  request: VideoRequest;
  signal: AbortSignal;
}

/** Learns the button from the person's click, when the extension could not press it. */
const learnPress = (signal: AbortSignal): ClickLearner =>
  createClickLearner({
    context: () => ({
      goal: "flow_generate",
      overlaySelector: SELECTORS.composerOverlay,
      pageState: flowGeneratePageState(),
      promptBox: activePromptBox(),
      site: "flow",
    }),
    onLearned: (recipe) => {
      void sendRecipeRecord(recipe);
    },
    signal,
  });

/** Presses once and waits, while a person who has to press is listened to. */
const generate = async (
  { onStep, signal }: Pick<MakeVideoOptions, "onStep" | "signal">,
  credits: number,
  toasts: ReturnType<typeof watchToasts>,
): Promise<HTMLElement> => {
  const listening = new AbortController();
  const untilDone = AbortSignal.any([signal, listening.signal]);
  const knownButtons = new Set<Element>();
  let starts = 0;
  let learner: ClickLearner | undefined;
  const onStart = (): void => {
    starts += 1;
    if (learner) {
      learner.confirmEffect();
      learner = undefined;
      onStep("making", credits);
    }
  };
  listenForStart(onStart, knownButtons, untilDone);

  try {
    const view = watchVideo(toasts, () => starts > 0);
    return await waitForVideo({
      askPerson: () => {
        learner = learnPress(untilDone);
        onStep("waitingForPress", credits);
      },
      keepInProject: async () => {
        if (await leavePictureView(signal)) {
          scrollToNewest();
        }
      },
      press: () => {
        onStep("making", credits);
        return pressOnce({
          countStarts: () => starts,
          onCandidate: (element) => {
            knownButtons.add(element);
          },
          signal,
        });
      },
      signal,
      view,
    });
  } catch (error) {
    // A second press can still make a video that costs credits.
    throw starts > 1 ? asPlainWarning(error) : error;
  } finally {
    listening.abort();
  }
};

/** Prepares everything in the open project, then starts the video once and waits for it. */
export const makeVideo = async ({
  commit,
  frames,
  onStep,
  request,
  signal,
}: MakeVideoOptions): Promise<VideoFile> => {
  onStep("preparing");
  const toasts = watchToasts();
  await turnAgentOff(signal);
  await clearComposer(signal);
  scrollToNewest();
  // Before the frames, because only video mode takes them as frames.
  const credits = await applyVideoSettings(signal);
  await addFrames(frames, toasts, signal);
  await writePrompt(request.prompt, signal);
  await pause(signal);
  await checkVideoSummary(signal);
  await checkVideoComposer(request.prompt, frames.length, signal);
  toasts.check();

  commit();
  const tile = await generate({ onStep, signal }, credits, toasts);
  onStep("saving");
  return downloadVideo(tile, signal);
};
