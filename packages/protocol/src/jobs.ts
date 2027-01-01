import type { ChatOrder, ChatReport } from "./chat";
import type { PictureOrder, PictureReport } from "./pictures";
import type { VideoOrder, VideoReport } from "./videos";

/** Everything the app asks the extension to do in a tab. */
export type JobOrder = ChatOrder | PictureOrder | VideoOrder;

/** Everything the extension reports about it. */
export type JobReport = ChatReport | PictureReport | VideoReport;
