import { VIDEO_WAIT_MS } from "@packages/protocol/limits";
import { wait } from "../../../page/dom";
import { FlowProblem } from "./flow-problem";

const POLL_MS = 1000;
/** When Flow shows no start for this long, the person is asked to look. */
const START_SEEN_MS = 30_000;

/** What can be seen of the video that was asked for. */
export interface VideoView<Found> {
  /** Throws when Flow says that it made none. */
  finished: () => Found | undefined;
  hasStarted: () => boolean;
  /** What else Flow said, for the error of a wait that took too long. */
  notes: () => readonly string[];
}

interface VideoWait<Found> {
  /** Asks the person to press the button, because nothing shows that it was pressed. */
  askPerson: () => void;
  /** Goes back to the project if something opened a picture or a video. */
  keepInProject: () => Promise<void>;
  /** Called once. */
  press: () => Promise<void>;
  signal: AbortSignal;
  view: VideoView<Found>;
}

const timedOut = (notes: readonly string[]): FlowProblem => {
  const minutes = VIDEO_WAIT_MS / 60_000;
  const said = notes.length > 0 ? ` Flow said: ${notes.join(" ")}` : "";
  return new FlowProblem(
    "timeout",
    `No video came for ${minutes} minutes, so tabgate stopped waiting. Look in Flow before you try again.${said}`,
  );
};

/** Presses Flow's button once and waits for the video. It never presses a second time. */
export const waitForVideo = async <Found>({
  askPerson,
  keepInProject,
  press,
  signal,
  view,
}: VideoWait<Found>): Promise<Found> => {
  await press();
  const pressedAt = Date.now();
  let hasAsked = false;
  while (Date.now() - pressedAt < VIDEO_WAIT_MS) {
    signal.throwIfAborted();
    await keepInProject();
    const found = view.finished();
    if (found !== undefined) {
      return found;
    }
    if (!hasAsked && !view.hasStarted() && Date.now() - pressedAt > START_SEEN_MS) {
      hasAsked = true;
      askPerson();
    }
    await wait(POLL_MS);
  }
  throw timedOut(view.notes());
};
