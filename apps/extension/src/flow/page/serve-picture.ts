import { collectFiles, splitFile, toFileInfo } from "@packages/protocol/files";
import type { PictureStep } from "@packages/protocol/picture-options";
import type { PictureOrder } from "@packages/protocol/pictures";
import { readNoticeWarning } from "../../page/notice-warning";
import { createPageJob } from "../../page/page-job";
import type { FlowPageMessage } from "../flow-messages";
import { makePicture } from "./make-picture";
import { openForJob } from "./open-for-job";
import { SELECTORS } from "./selectors";
import type { PageOrder } from "./serve-orders";

const BANNER_TEXTS = {
  making: "Flow is making the picture. Leave this tab open.",
  opening: "tabgate is opening its project.",
  preparing: "tabgate is preparing the picture. Please do not type here.",
  saving: "tabgate is saving the picture.",
  waitingForPress: "tabgate could not press the arrow button. Please press it yourself.",
  waitingForRetry:
    "No picture came, and tabgate could not press Retry. Press Retry on it, or Stop.",
} as const satisfies Record<PictureStep, string>;

type StartOrder = Extract<PictureOrder, { type: "pictureStart" }>;

/** The job that makes one picture, once its reference pictures arrived. */
export const preparePicture = (
  port: chrome.runtime.Port,
  { accounts = [], id, references, request }: StartOrder,
): PageOrder => {
  const job = createPageJob<PictureStep, FlowPageMessage>({
    bannerTexts: BANNER_TEXTS,
    port,
    readWarning: () => readNoticeWarning("Flow", SELECTORS.notice),
    toFailed: ({ accountIssue, id: failed, isWarning, problem }) => ({
      ...(accountIssue && { accountIssue }),
      id: failed,
      isWarning,
      problem,
      type: "pictureFailed",
    }),
    toStep: (stepped, step) => ({ id: stepped, step, type: "pictureStep" }),
  });

  return {
    collector: collectFiles(references),
    run: (files) =>
      job.run(id, async ({ commit, onStep, send, signal }) => {
        onStep("opening");
        await openForJob(accounts, send, signal);
        const file = await makePicture({
          commit,
          onStep,
          references: files,
          request,
          signal,
        });
        send({ file: toFileInfo(file), id, type: "pictureFile" });
        for (const data of splitFile(file)) {
          send({ data, id, type: "filePart" });
        }
      }),
    stop: job.stop,
  };
};
