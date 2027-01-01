import type { FlowProjectPath } from "@packages/protocol/flow-project";
import type { OnConnected } from "@packages/protocol/peer";
import type { PictureOrder, PictureReport } from "@packages/protocol/pictures";
import type { VideoOrder, VideoReport } from "@packages/protocol/videos";
import { createSiteDesk } from "../desk/site-desk";
import { showTab } from "../tabs/work-tab";
import { keepRendering, stopRendering } from "./debugger-click";
import { FLOW_PORT, flowPageMessageSchema, type FlowPageMessage } from "./flow-messages";
import { flowPath, forgetTestProject, saveTestProject } from "./flow-project";

const SITE = { key: "flowTabId", origin: "https://flow.google.com" } as const;

const TEXTS = {
  notOpened: "Flow did not open. Sign in to Flow in the tabgate tab of Chrome, then try again.",
  tabClosed:
    "The Flow tab was closed or left Flow. Look in Flow before you try again, because what you asked for may be there.",
} as const;

type Order = PictureOrder | VideoOrder;
type Report = PictureReport | VideoReport;
type StartOrder = Extract<Order, { type: "pictureStart" | "videoStart" }>;

const isStart = (order: Order): order is StartOrder =>
  order.type === "pictureStart" || order.type === "videoStart";

const isFailure = (report: Report): boolean =>
  report.type === "pictureFailed" || report.type === "videoFailed";

const isLastReport = (report: Report, bytesLeft: number): boolean =>
  isFailure(report) || (report.type === "filePart" && bytesLeft === 0);

const waitsForPress = (report: Report): boolean =>
  (report.type === "pictureStep" || report.type === "videoStep") &&
  report.step === "waitingForPress";

/** Opens Flow for each picture or video and carries the messages between the app and the page. */
export const connectFlowDesk: OnConnected<Order, Report> = (send) =>
  createSiteDesk<Order, StartOrder>({
    follow: ({ end, order: { flowProject, id, type }, tabId }) => {
      let bytesLeft = 0;

      const report = (message: Report): void => {
        if (message.type === "pictureFile" || message.type === "videoFile") {
          bytesLeft = message.file.bytes;
        } else if (message.type === "filePart") {
          bytesLeft -= atob(message.data).length;
        } else if (waitsForPress(message)) {
          void showTab(tabId);
        }
        send(message);
        if (isLastReport(message, bytesLeft)) {
          end(isFailure(message) ? "failed" : "done");
        }
      };

      const rememberProject = (path: FlowProjectPath): void => {
        if (flowProject === undefined) {
          void saveTestProject(path);
        } else {
          const opened = type === "videoStart" ? "videoProjectOpened" : "flowProjectOpened";
          send({ id, path, type: opened });
        }
      };

      const receive = (message: FlowPageMessage): void => {
        switch (message.type) {
          case "projectMissing": {
            // The program keeps each project, because a slow page looks the same as a missing one.
            if (flowProject === undefined) {
              void forgetTestProject();
            }
            return;
          }
          case "projectOpened": {
            rememberProject(message.path);
            return;
          }
          case "ready": {
            return;
          }
          case "filePart":
          case "flowProjectOpened":
          case "pictureFailed":
          case "pictureFile":
          case "pictureStep":
          case "videoFailed":
          case "videoFile":
          case "videoProjectOpened":
          case "videoStep": {
            report(message);
          }
        }
      };

      return (rawMessage) => {
        receive(flowPageMessageSchema.parse(rawMessage));
      };
    },
    isStart,
    isStop: ({ type }) => type === "pictureStop" || type === "videoStop",
    // The composer keeps frames and settings, so a video starts on a page that was loaded anew.
    needsFreshPage: ({ type }) => type === "videoStart",
    onFailed: ({ id, type }, problem, accountIssue) => {
      const failure = { ...(accountIssue && { accountIssue }), id, isWarning: false, problem };
      send(
        type === "videoStart"
          ? { ...failure, code: "page", type: "videoFailed" }
          : { ...failure, type: "pictureFailed" },
      );
    },
    pathOf: ({ flowProject }) => flowPath(flowProject),
    portName: FLOW_PORT,
    rendering: { start: keepRendering, stop: stopRendering },
    site: SITE,
    texts: TEXTS,
  });
