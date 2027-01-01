import type { FileCollector, PictureFile } from "@packages/protocol/files";
import { flowOrderSchema, type FlowOrder, type FlowPageMessage } from "../flow-messages";
import { preparePicture } from "./serve-picture";
import { prepareVideo } from "./video/serve-video";

/** The one job of a connection, which runs when all of its files arrived. */
export interface PageOrder {
  collector: FileCollector;
  run: (files: PictureFile[]) => Promise<void>;
  stop: () => void;
}

/** Does the one job that this connection is for. Closing the connection stops the work. */
export const serveOrders = (port: chrome.runtime.Port): void => {
  let job: PageOrder | undefined;

  const prepare = (message: FlowOrder): void => {
    switch (message.type) {
      case "filePart": {
        job?.collector.add(message.data);
        break;
      }
      case "pictureStart": {
        job = preparePicture(port, message);
        break;
      }
      case "videoStart": {
        job = prepareVideo(port, message);
        break;
      }
      case "pictureStop":
      case "videoStop": {
        job?.stop();
        return;
      }
    }
    const files = job?.collector.files();
    if (job && files) {
      void job.run(files);
    }
  };

  port.onMessage.addListener((raw: unknown) => {
    prepare(flowOrderSchema.parse(raw));
  });
  port.postMessage({ type: "ready" } satisfies FlowPageMessage);
};
