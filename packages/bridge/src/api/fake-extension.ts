import OpenAI from "openai";
import type { AccountIssue } from "@packages/protocol/accounts";
import { geminiChatPathSchema } from "@packages/protocol/chat";
import {
  collectFiles,
  splitFile,
  toFileInfo,
  type FileCollector,
  type PictureFile,
  type VideoFile,
} from "@packages/protocol/files";
import { flowProjectPathSchema } from "@packages/protocol/flow-project";
import type { JobOrder, JobReport } from "@packages/protocol/jobs";
import type { Peer } from "@packages/protocol/peer";
import type { VideoFailure } from "@packages/protocol/videos";
import { createUsedUpAccounts, type UsedUpAccounts } from "../accounts/used-up-accounts";
import { createChromeJobs, type ChromeJobs } from "../extension-link/chrome-jobs";
import { createWarningLock, type WarningLock } from "../warnings/warning-lock";
import { serveApi, type ApiDoor, type ApiOptions } from "./api-server";

export const TOKEN = "0123456789abcdef0123456789abcdef";

export type ChatStart = Extract<JobOrder, { type: "chatStart" }>;

type PictureStart = Extract<JobOrder, { type: "pictureStart" }>;

type VideoStart = Extract<JobOrder, { type: "videoStart" }>;

/** A video that was asked for, with the frames that came along. */
export interface FakeVideo {
  frames: PictureFile[];
  order: VideoStart;
}

/** A picture that was asked for, with the reference pictures that came along. */
export interface FakePicture {
  order: PictureStart;
  references: PictureFile[];
}

/** Files that still arrive, and what to do once they are whole. */
interface Upload {
  collector: FileCollector;
  done: (files: PictureFile[]) => void;
}

/** How far the extension gets by itself before it waits for the test. */
export type Pace = "answer" | "nothing" | "opening" | "preparing" | "pressing";

/** A PNG that is only its header, which is all that is read of it here. */
export const fakePng = (width = 768, height = 1376, mark = 0): PictureFile => {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  view.setUint8(32, mark);
  return { bytes, mediaType: "image/png" };
};

/** An mp4 that is only its first box, which is all that is read of it here. */
export const fakeMp4 = (mark = 0): VideoFile => {
  const bytes = new Uint8Array([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109, mark]);
  return { bytes, mediaType: "video/mp4" };
};

export interface FakeExtension {
  chrome: ChromeJobs;
  /** The job fails, with or without a warning of the site. */
  fail: (order: ChatStart, isWarning?: boolean) => void;
  failPicture: (picture: FakePicture, isWarning?: boolean, problem?: string) => void;
  /** The page cannot use the account: Flow's usage limit, or it did not open. */
  refuseAccount: (job: FakePicture | FakeVideo, issue?: AccountIssue) => void;
  /** The picture goes out, after the Flow project was named. */
  make: (picture: FakePicture, file?: PictureFile) => void;
  /** The answer goes out, after the chat was named. */
  answer: (order: ChatStart, text?: string, chat?: string) => void;
  client: OpenAI;
  door: ApiDoor;
  extension: Peer<JobReport>;
  /** Every message that was to be typed into Gemini, oldest first. */
  messages: ChatStart[];
  /** Every video that was to be made, oldest first. */
  videos: FakeVideo[];
  failVideo: (video: FakeVideo, code?: VideoFailure, problem?: string) => void;
  /** Flow is pressed and the video goes out. */
  makeVideo: (video: FakeVideo, file?: VideoFile) => void;
  /** Reports a step of a video, as the page does before it presses. */
  videoStep: (video: FakeVideo, step: "making" | "preparing" | "waitingForPress") => void;
  /** Every picture that was to be made, oldest first. */
  pictures: FakePicture[];
  pace: Pace;
  stopped: string[];
  url: string;
  usedUp: UsedUpAccounts;
  warnings: WarningLock;
}

/** For tests: the server with an extension that does what the test says. */
export const startFakeExtension = async (
  options?: Partial<
    Pick<
      ApiOptions,
      | "apps"
      | "connectRequests"
      | "conversations"
      | "flowProject"
      | "host"
      | "projects"
      | "requestTimes"
      | "videos"
    > & { usedUp: UsedUpAccounts }
  >,
): Promise<FakeExtension> => {
  const warnings = createWarningLock();
  const usedUp = options?.usedUp ?? createUsedUpAccounts();
  const chrome = createChromeJobs(
    options?.host?.readAccounts ?? (() => []),
    warnings,
    undefined,
    usedUp,
  );
  const messages: ChatStart[] = [];
  const stopped: string[] = [];
  const pictures: FakePicture[] = [];
  const videos: FakeVideo[] = [];
  const uploads = new Map<string, Upload>();
  let chats = 0;

  const extension = chrome.onConnected((order) => {
    switch (order.type) {
      case "chatStart": {
        messages.push(order);
        setImmediate(() => {
          play(order);
        });
        return;
      }
      case "pictureStart": {
        const done = (references: PictureFile[]): void => {
          const picture = { order, references };
          pictures.push(picture);
          setImmediate(() => {
            playPicture(picture);
          });
        };
        uploads.set(order.id, { collector: collectFiles(order.references), done });
        receiveUpload(order.id);
        return;
      }
      case "videoStart": {
        const done = (frames: PictureFile[]): void => {
          const video = { frames, order };
          videos.push(video);
          setImmediate(() => {
            playVideo(video);
          });
        };
        uploads.set(order.id, { collector: collectFiles(order.frames), done });
        receiveUpload(order.id);
        return;
      }
      case "filePart": {
        receiveUpload(order.id, order.data);
        return;
      }
      case "chatStop":
      case "pictureStop":
      case "videoStop": {
        stopped.push(order.id);
      }
    }
  });

  const step = (id: string, name: "answering" | "opening" | "preparing"): void => {
    extension.receive({ id, step: name, type: "chatStep" });
  };

  const answer = ({ chat, id }: ChatStart, text?: string, opened?: string): void => {
    chats += chat ? 0 : 1;
    const path = geminiChatPathSchema.parse(opened ?? chat ?? `/app/chat${chats}`);
    extension.receive({ id, path, type: "chatOpened" });
    step(id, "answering");
    const answerText = text ?? `answer ${messages.length}`;
    extension.receive({ id, isLast: true, text: answerText, type: "chatAnswerPart" });
  };

  const fail = ({ id }: ChatStart, isWarning = false): void => {
    const problem = isWarning ? "Limit" : "No code block";
    extension.receive({ id, isWarning, problem, type: "chatFailed" });
  };

  const play = (order: ChatStart): void => {
    if (fake.pace === "nothing") {
      return;
    }
    step(order.id, "opening");
    if (fake.pace === "opening") {
      return;
    }
    step(order.id, "preparing");
    if (fake.pace === "answer") {
      answer(order);
    }
  };

  const receiveUpload = (id: string, data?: string): void => {
    const upload = uploads.get(id);
    if (data !== undefined) {
      upload?.collector.add(data);
    }
    const files = upload?.collector.files();
    if (upload && files) {
      uploads.delete(id);
      upload.done(files);
    }
  };

  const videoStep: FakeExtension["videoStep"] = ({ order: { id } }, name) => {
    extension.receive({
      id,
      step: name,
      type: "videoStep",
      ...(name === "making" && { credits: 10 }),
    });
  };

  const sendFile = (id: string, file: PictureFile | VideoFile): void => {
    for (const data of splitFile(file)) {
      extension.receive({ data, id, type: "filePart" });
    }
  };

  const makeVideo: FakeExtension["makeVideo"] = (video, file = fakeMp4(videos.length)) => {
    const { flowProject, id } = video.order;
    const made = flowProject === "new" ? "/project/made" : flowProject;
    extension.receive({ id, path: flowProjectPathSchema.parse(made), type: "videoProjectOpened" });
    videoStep(video, "making");
    extension.receive({ file: toFileInfo(file), id, type: "videoFile" });
    sendFile(id, file);
  };

  const failVideo: FakeExtension["failVideo"] = (
    { order: { id } },
    code = "failed",
    problem = "Flow could not make this video",
  ) => {
    extension.receive({ code, id, isWarning: false, problem, type: "videoFailed" });
  };

  const playVideo = (video: FakeVideo): void => {
    if (fake.pace === "nothing") {
      return;
    }
    const { id } = video.order;
    extension.receive({ id, step: "opening", type: "videoStep" });
    if (fake.pace === "opening") {
      return;
    }
    videoStep(video, "preparing");
    if (fake.pace === "pressing") {
      videoStep(video, "waitingForPress");
    }
    if (fake.pace === "answer") {
      makeVideo(video);
    }
  };

  const pictureStep = (
    id: string,
    name: "making" | "opening" | "preparing" | "waitingForPress",
  ): void => {
    extension.receive({ id, step: name, type: "pictureStep" });
  };

  const failPicture = (
    { order: { id } }: FakePicture,
    isWarning = false,
    problem?: string,
  ): void => {
    const message = problem ?? (isWarning ? "Unusual activity" : "No picture");
    extension.receive({ id, isWarning, problem: message, type: "pictureFailed" });
  };

  const refuseAccount: FakeExtension["refuseAccount"] = ({ order }, issue = "usedUp") => {
    const isUsedUp = issue === "usedUp";
    const failure = {
      accountIssue: issue,
      id: order.id,
      isWarning: isUsedUp,
      problem: isUsedUp
        ? "Flow says: You've reached your usage limit. You have not been charged for this generation."
        : "Flow could not be opened with this account.",
    };
    extension.receive(
      order.type === "videoStart"
        ? { ...failure, code: isUsedUp ? "quota" : "page", type: "videoFailed" }
        : { ...failure, type: "pictureFailed" },
    );
  };

  const make = ({ order }: FakePicture, file = fakePng(768, 1376, pictures.length)): void => {
    const { flowProject, id } = order;
    const made = flowProject === "new" ? "/project/made" : flowProject;
    extension.receive({ id, path: flowProjectPathSchema.parse(made), type: "flowProjectOpened" });
    pictureStep(id, "making");
    extension.receive({ file: toFileInfo(file), id, type: "pictureFile" });
    sendFile(id, file);
  };

  const playPicture = (picture: FakePicture): void => {
    const { id } = picture.order;
    if (fake.pace === "nothing") {
      return;
    }
    pictureStep(id, "opening");
    if (fake.pace === "opening") {
      return;
    }
    pictureStep(id, "preparing");
    if (fake.pace === "pressing") {
      pictureStep(id, "waitingForPress");
    }
    if (fake.pace === "answer") {
      make(picture);
    }
  };

  const door = await serveApi({
    ...options,
    hostName: "The test",
    jobs: chrome.api,
    port: 0,
    token: TOKEN,
  });
  const url = `http://127.0.0.1:${door.port}/v1`;
  const fake: FakeExtension = {
    answer,
    chrome,
    client: new OpenAI({ apiKey: TOKEN, baseURL: url }),
    door,
    extension,
    fail,
    failPicture,
    failVideo,
    make,
    makeVideo,
    messages,
    pace: "answer",
    pictures,
    refuseAccount,
    stopped,
    url,
    usedUp,
    videos,
    videoStep,
    warnings,
  };
  return fake;
};
