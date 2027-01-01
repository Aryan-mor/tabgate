import { createHash } from "node:crypto";
import type { PictureFile } from "@packages/protocol/files";
import { NEW_FLOW_PROJECT } from "@packages/protocol/flow-project";
import type { PictureStep } from "@packages/protocol/picture-options";
import type { JobDoor } from "../../extension-link/chrome-jobs";
import { startFlowJob } from "../../flow/flow-job";
import { createOutcome, failureCode, refusalError, type Plan, type Reply, type Run } from "../run";
import { now } from "../wire";
import type { FlowProjectStore } from "./flow-project";
import {
  FLOW_MINORS_MESSAGE,
  isMinorsRefusalText,
  planPictureVariants,
  type PictureVariant,
} from "./minors";
import { readPicture } from "./picture-bytes";
import type { PictureTask } from "./picture-request";

/**
 * From these steps on, Flow can have the picture. `waitingForPress` is not one of them: the button
 * was not pressed, and waiting for a caller that left would hold the line.
 */
const SENT_STEPS: ReadonlySet<PictureStep | "inLine"> = new Set([
  "preparing",
  "making",
  "waitingForRetry",
  "saving",
]);

const pictureReply = ({ bytes, mediaType }: PictureFile): Reply => {
  const facts = readPicture(bytes);
  return {
    body: {
      created: now(),
      data: [{ b64Json: Buffer.from(bytes).toString("base64") }],
      outputFormat: mediaType.replace("image/", ""),
      size: facts && `${facts.width}x${facts.height}`,
    },
    events: [],
  };
};

/** One picture, and the accounts the caller narrows it to. */
export interface PictureOptions {
  accounts?: readonly string[] | undefined;
  task: PictureTask;
}

/** Starts the job, retrying once without person references on a minors refusal. */
const askFlow = (
  jobs: JobDoor,
  project: FlowProjectStore,
  { accounts, task }: PictureOptions,
  onProgress: () => void,
): Run => {
  const { fail, outcome, succeed } = createOutcome();
  const { first, retry } = planPictureVariants(task.request, task.references);
  let step: PictureStep | "inLine" = "inLine";
  let isRetrying = false;
  let isCancelled = false;
  /** A person who was asked to press may have started a second picture. */
  let hasAskedPerson = false;
  let opened: string | null = null;
  let stopCurrent = (): void => undefined;

  const setStep = (next: PictureStep | "inLine"): void => {
    hasAskedPerson ||= next === "waitingForPress" || next === "waitingForRetry";
    step = next;
    onProgress();
  };

  const launch = (variant: PictureVariant, isRetry: boolean) =>
    startFlowJob(
      jobs,
      {
        ...variant,
        accounts,
        flowProject: (account) => project.read(account) ?? NEW_FLOW_PROJECT,
      },
      {
        onAccountRefused: () => {
          if (hasAskedPerson) {
            return false;
          }
          setStep("inLine");
          return true;
        },
        onFailed: (problem, isWarning = false, reason) => {
          if (isCancelled) {
            return;
          }
          const minorsRefusal = !reason && !isWarning && isMinorsRefusalText(problem);
          if (!minorsRefusal) {
            fail(failureCode(isWarning, reason), problem);
            return;
          }
          if (!isRetry && retry) {
            const next = launch(retry, true);
            if (!next.ok) {
              const error = refusalError(next);
              fail(error.code, error.message);
              return;
            }
            isRetrying = true;
            stopCurrent = next.stop;
            setStep(next.step);
            return;
          }
          fail("flow_minors_refusal", FLOW_MINORS_MESSAGE);
        },
        onFile: (file) => {
          succeed(() => pictureReply(file));
        },
        onOpened: (path, account) => {
          opened = path;
          project.write(path, account);
          onProgress();
        },
        onStep: setStep,
      },
    );

  const started = launch(first, false);
  if (!started.ok) {
    throw refusalError(started);
  }
  stopCurrent = started.stop;
  step = started.step;

  return {
    cancel: () => {
      isCancelled = true;
      stopCurrent();
      fail("request_stopped", "The request was stopped.");
    },
    isSent: () => isRetrying || SENT_STEPS.has(step),
    opened: () => opened,
    outcome,
    progress: () => ({ kind: "picture", step }),
  };
};

export const planPicture = (
  jobs: JobDoor,
  project: FlowProjectStore,
  options: PictureOptions,
): Plan => ({
  // Not the body: a form is written differently each time it is sent.
  content: JSON.stringify([
    options.task.request,
    ...options.task.references.map(({ description, file, kind, minor }) => [
      minor,
      kind ?? null,
      description ?? null,
      file ? createHash("sha256").update(file.bytes).digest("hex") : null,
    ]),
  ]),
  start: (onProgress) => askFlow(jobs, project, options, onProgress),
});
