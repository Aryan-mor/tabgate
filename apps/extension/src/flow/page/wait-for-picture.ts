import type { PictureStep } from "@packages/protocol/picture-options";
import type { RecipeGoal, RecipeIdentity, RecipePageState } from "@packages/protocol/recipes";
import { pause, textOf, wait } from "../../page/dom";
import { readNoticeWarning } from "../../page/notice-warning";
import { PageProblem } from "../../page/page-problem";
import { findWarning } from "../../page/warnings";
import { withoutSpaces } from "../../page/write-text";
import { createClickLearner, type ClickLearner } from "../../recipes/learn-click";
import { sendRecipeRecord } from "../../recipes/recipe-messages";
import { activePromptBox } from "./find-button";
import { leavePictureView } from "./picture-view";
import { flowGeneratePageState, pressGenerate, pressRetry } from "./press-button";
import { SELECTORS, TEXTS } from "./selectors";
import {
  findFailedTile,
  findNewPicture,
  referencePictureIds,
  scrollToNewest,
  tilePictureIds,
  visiblePictureIds,
} from "./tiles";

const POLL_MS = 500;
const MAX_FAILURES = 3;
const TOTAL_TIMEOUT_MS = 20 * 60 * 1000;
/** After this time the user is asked to look, but the picture is still accepted. */
const MAKING_TIMEOUT_MS = 3 * 60 * 1000;

const isStartButton = (target: EventTarget | null, knownButtons: ReadonlySet<Element>): boolean => {
  const button = target instanceof Element ? target.closest("button") : null;
  return (
    button !== null &&
    (knownButtons.has(button) ||
      button.matches(SELECTORS.generate) ||
      TEXTS.retry.test(`${button.ariaLabel ?? ""} ${button.textContent}`))
  );
};

const isPromptSent = ({
  altKey,
  ctrlKey,
  isTrusted,
  key,
  metaKey,
  shiftKey,
  target,
}: KeyboardEvent): boolean =>
  isTrusted &&
  key === "Enter" &&
  !shiftKey &&
  !ctrlKey &&
  !altKey &&
  !metaKey &&
  target instanceof Element &&
  target.closest(SELECTORS.promptBox) !== null;

const isWarning = (element: Element): boolean => findWarning([textOf(element)]) !== undefined;

const toWarning = (element: Element): PageProblem =>
  new PageProblem(`Flow says: ${textOf(element).slice(0, 300)}`, true);

/** Everything that was there before the picture was started, so it is never taken for news. */
const createPast = () => {
  const pictures = new Set<string>();
  const references = new Set<string>();
  let failedTile: HTMLElement | undefined;
  return {
    /** What came since the last look. A retry in the same tile clears it first, so it counts again. */
    findNews: (): "failed" | HTMLImageElement | undefined => {
      const tile = findFailedTile(references);
      const isNews = tile !== undefined && tile !== failedTile;
      failedTile = tile;
      if (!isNews) {
        return findNewPicture(pictures, references);
      }
      if (isWarning(tile)) {
        throw toWarning(tile);
      }
      return "failed";
    },
    hasFailedTileChanged: (): boolean =>
      failedTile !== undefined && findFailedTile(references) !== failedTile,
    /** The project's older tiles load late, so this runs until the moment of the start. */
    update: (): void => {
      for (const id of visiblePictureIds()) {
        pictures.add(id);
      }
      for (const id of referencePictureIds()) {
        references.add(id);
      }
      failedTile = findFailedTile(references);
    },
  };
};

/**
 * Calls back each time a picture is started, with the mouse or with the keyboard. The extension's
 * own debugger click counts as trusted too, so it is noticed the same way as the user's press.
 */
const listenForStart = (
  onStart: () => void,
  knownButtons: ReadonlySet<Element>,
  signal: AbortSignal,
): void => {
  const options = { capture: true, signal };
  document.addEventListener(
    "click",
    ({ isTrusted, target }) => {
      if (isTrusted && isStartButton(target, knownButtons)) {
        onStart();
      }
    },
    options,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (isPromptSent(event)) {
        onStart();
      }
    },
    options,
  );
};

interface Waiting {
  /** Throws when the prompt box no longer holds what was put there. */
  checkPrompt: () => Promise<void>;
  onLearned?: (recipe: RecipeIdentity) => Promise<boolean>;
  onStep: (step: PictureStep) => void;
  signal: AbortSignal;
}

/** Presses Flow's button itself, until the new picture is there. The user can still press it. */
export const waitForPicture = async ({
  checkPrompt,
  onLearned = sendRecipeRecord,
  onStep,
  signal,
}: Waiting): Promise<HTMLImageElement> => {
  const deadline = Date.now() + TOTAL_TIMEOUT_MS;
  const past = createPast();
  const listening = new AbortController();
  const progress: {
    failures: number;
    hasStarted: boolean;
    makingSince?: number;
    needsRetry: boolean;
    starts: number;
  } = {
    failures: 0,
    hasStarted: false,
    needsRetry: false,
    starts: 0,
  };
  let learning:
    | {
        controller: AbortController;
        goal: RecipeGoal;
        learner: ClickLearner;
        promptBefore: string;
        tilesBefore: number;
        wasInOverlay: boolean;
      }
    | undefined;

  const stopLearning = (): void => {
    learning?.controller.abort();
    learning = undefined;
  };

  const beginLearning = (goal: RecipeGoal, pageState: RecipePageState): void => {
    stopLearning();
    const controller = new AbortController();
    const learner = createClickLearner({
      context: () => ({
        goal,
        overlaySelector: SELECTORS.composerOverlay,
        pageState: goal === "flow_generate" ? flowGeneratePageState() : "failed_tile",
        promptBox: activePromptBox(),
        site: "flow",
      }),
      onLearned: (recipe) => {
        void onLearned(recipe);
      },
      signal: AbortSignal.any([signal, listening.signal, controller.signal]),
    });
    learning = {
      controller,
      goal,
      learner,
      promptBefore: withoutSpaces(activePromptBox()?.textContent ?? ""),
      tilesBefore: tilePictureIds().size,
      wasInOverlay: pageState === "overlay",
    };
  };

  const countStarts = (): number => progress.starts;

  const start = (): void => {
    if (learning) {
      learning.learner.confirmEffect();
      stopLearning();
    }
    progress.starts += 1;
    if (!progress.hasStarted) {
      past.update();
    }
    progress.hasStarted = true;
    progress.needsRetry = false;
    progress.makingSince = Date.now();
    onStep("making");
  };

  const askAgain = (): void => {
    delete progress.makingSince;
    beginLearning("flow_retry", "failed_tile");
    onStep("waitingForRetry");
  };

  const didUserClickTakeEffect = (): boolean => {
    if (!learning?.learner.hasPending()) {
      return false;
    }
    if (learning.goal === "flow_generate") {
      const promptNow = withoutSpaces(activePromptBox()?.textContent ?? "");
      const promptCleared = learning.promptBefore !== "" && promptNow === "";
      const overlayClosed = learning.wasInOverlay && flowGeneratePageState() !== "overlay";
      const newTile = tilePictureIds().size > learning.tilesBefore;
      return promptCleared || overlayClosed || newTile;
    }
    return past.hasFailedTileChanged() || tilePictureIds().size > learning.tilesBefore;
  };

  const countFailure = (): void => {
    progress.failures += 1;
    if (progress.failures === MAX_FAILURES) {
      throw new PageProblem(`Flow could not make this picture in ${MAX_FAILURES} tries.`);
    }
    delete progress.makingSince;
    progress.needsRetry = true;
  };

  const look = (): HTMLImageElement | undefined => {
    const warning = readNoticeWarning("Flow", SELECTORS.notice);
    if (warning) {
      throw warning;
    }
    if (!progress.hasStarted) {
      past.update();
      return undefined;
    }
    const news = past.findNews();
    if (news === "failed") {
      countFailure();
      return undefined;
    }
    if (!news && Date.now() - (progress.makingSince ?? Date.now()) > MAKING_TIMEOUT_MS) {
      askAgain();
    }
    return news;
  };

  /** A click that missed Flow's button can open a picture, where nothing can be seen or pressed. */
  const returnToProject = async (): Promise<void> => {
    if (!(await leavePictureView(signal))) {
      return;
    }
    scrollToNewest();
    // Before the start, a press must not make a picture from other words or pictures.
    if (!progress.hasStarted) {
      await checkPrompt();
    }
  };

  const knownButtons = new Set<Element>();
  const onCandidate = (element: HTMLElement): void => {
    knownButtons.add(element);
  };

  /** Presses Retry itself after a failure, and asks the user only when that did not work. */
  const retryIfNeeded = async (): Promise<void> => {
    if (!progress.needsRetry) {
      return;
    }
    progress.needsRetry = false;
    const before = countStarts();
    await pause(signal);
    // The user pressed Retry during the pause, so a second press would start another picture.
    if (countStarts() > before) {
      return;
    }
    onStep("making");
    const outcome = await pressRetry({
      beforeAttempt: returnToProject,
      countStarts,
      onCandidate,
      signal,
    });
    if (!outcome.ok && progress.makingSince === undefined) {
      askAgain();
    }
  };

  listenForStart(start, knownButtons, AbortSignal.any([signal, listening.signal]));
  try {
    past.update();
    const outcome = await pressGenerate({
      beforeAttempt: returnToProject,
      countStarts,
      onCandidate,
      onStart: start,
      signal,
    });
    if (!outcome.ok) {
      await returnToProject();
      beginLearning("flow_generate", flowGeneratePageState());
      onStep("waitingForPress");
    }
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      if (didUserClickTakeEffect()) {
        start();
      }
      await returnToProject();
      const picture = look();
      if (picture) {
        return picture;
      }
      await retryIfNeeded();
      await wait(POLL_MS);
    }
  } finally {
    stopLearning();
    listening.abort();
  }
  throw new PageProblem("No picture came for 20 minutes, so tabgate stopped waiting.");
};
