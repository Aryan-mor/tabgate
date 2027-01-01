import { collectFiles, splitFile, toFileInfo } from "@packages/protocol/files";
import type { VideoFailure, VideoOrder, VideoStep } from "@packages/protocol/videos";
import { readNoticeWarning } from "../../../page/notice-warning";
import { createPageJob } from "../../../page/page-job";
import { UsageLimitProblem } from "../../../page/page-problem";
import type { FlowPageMessage } from "../../flow-messages";
import { openForJob } from "../open-for-job";
import { SELECTORS } from "../selectors";
import type { PageOrder } from "../serve-orders";
import { FlowProblem } from "./flow-problem";
import { makeVideo } from "./make-video";

const BANNER_TEXTS = {
  making: "Flow is making the video. Leave this tab open.",
  opening: "tabgate is opening its project.",
  preparing: "tabgate is preparing the video. Please do not type here.",
  saving: "tabgate is saving the video.",
  waitingForPress:
    "tabgate is not sure Flow started. If no video is being made, press the arrow button. It costs credits.",
} as const satisfies Record<VideoStep, string>;

type StartOrder = Extract<VideoOrder, { type: "videoStart" }>;

const codeOf = (error: unknown): VideoFailure => {
  if (error instanceof FlowProblem) {
    return error.code;
  }
  return error instanceof UsageLimitProblem ? "quota" : "page";
};

/** The job that makes one video, once its frames arrived. */
export const prepareVideo = (
  port: chrome.runtime.Port,
  { accounts = [], frames, id, request }: StartOrder,
): PageOrder => {
  let credits: number | undefined;
  const job = createPageJob<VideoStep, FlowPageMessage>({
    bannerTexts: BANNER_TEXTS,
    port,
    readWarning: () => readNoticeWarning("Flow", SELECTORS.notice),
    toFailed: ({ accountIssue, error, id: failed, isWarning, problem }) => ({
      ...(accountIssue && { accountIssue }),
      code: codeOf(error),
      id: failed,
      isWarning,
      problem,
      type: "videoFailed",
    }),
    toStep: (stepped, step) => ({
      id: stepped,
      step,
      type: "videoStep",
      ...(credits !== undefined && { credits }),
    }),
  });

  return {
    collector: collectFiles(frames),
    run: (files) =>
      job.run(id, async ({ commit, onStep, send, signal }) => {
        onStep("opening");
        await openForJob(accounts, send, signal);
        const file = await makeVideo({
          commit,
          frames: files,
          onStep: (step, cost) => {
            credits = cost ?? credits;
            onStep(step);
          },
          request,
          signal,
        });
        send({ file: toFileInfo(file), id, type: "videoFile" });
        for (const data of splitFile(file)) {
          send({ data, id, type: "filePart" });
        }
      }),
    stop: job.stop,
  };
};
