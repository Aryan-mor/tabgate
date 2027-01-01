import type { JobDoor } from "../extension-link/chrome-jobs";
import type { ApiActivity } from "./activity";
import type { AppBook, Caller } from "./apps/app-book";
import { helloRoutes } from "./capabilities/hello";
import type { HostFacts } from "./capabilities/host-facts";
import { statusRoutes } from "./capabilities/status";
import { chatRoutes } from "./chat/chat-routes";
import type { ConversationBooks } from "./chat/conversations";
import type { ConnectRequests } from "./connect/connect-requests";
import { connectRoutes, disconnectRoutes } from "./connect/connect-routes";
import { proveRoutes } from "./connect/prove";
import { modelRoutes } from "./models";
import type { FlowProjectStore } from "./pictures/flow-project";
import { pictureRoutes } from "./pictures/picture-routes";
import type { ProjectBook } from "./projects/project-book";
import { projectRoutes } from "./projects/project-routes";
import type { RequestBook } from "./requests/request-book";
import { requestRoutes } from "./requests/request-routes";
import type { Route } from "./route";
import type { AnswerRun } from "./run-answerer";
import type { VideoOptions } from "./videos/ask-flow-video";
import { videoRoutes } from "./videos/video-routes";

export interface RouteParts {
  activity: () => ApiActivity;
  answer: AnswerRun;
  apps: AppBook;
  books: ConversationBooks;
  connectRequests: ConnectRequests;
  flowProject: FlowProjectStore;
  host: HostFacts;
  hostName: string;
  jobs: JobDoor;
  projects: ProjectBook;
  requests: RequestBook;
  token: string;
  videos?: VideoOptions | undefined;
}

export interface ApiRoutes {
  /** Need a key. */
  keyed: readonly Route<[Caller]>[];
  /** Need none. */
  open: readonly Route<[]>[];
}

/** Every address of the API. The documentation is compared with this list. */
export const createRoutes = ({
  activity,
  answer,
  apps,
  books,
  connectRequests,
  flowProject,
  host,
  hostName,
  jobs,
  projects,
  requests,
  token,
  videos,
}: RouteParts): ApiRoutes => ({
  keyed: [
    ...modelRoutes(videos !== undefined),
    ...chatRoutes({ answer, books, jobs }),
    ...pictureRoutes({ answer, jobs, project: flowProject, projects }),
    ...videoRoutes({ answer, jobs, project: flowProject, projects, videos }),
    ...projectRoutes(projects),
    ...requestRoutes(requests),
    ...statusRoutes(host, activity, videos),
    ...disconnectRoutes(apps),
  ],
  open: [
    ...helloRoutes(hostName, host, videos !== undefined),
    ...connectRoutes({ apps, requests: connectRequests }),
    ...proveRoutes(apps, token),
  ],
});
