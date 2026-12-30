import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { APP_HOST } from "@packages/protocol/address";
import type { JobDoor } from "../extension-link/chrome-jobs";
import { portProblem } from "../port-problem";
import { createActivity, type ApiActivity } from "./activity";
import { ApiError, toApiError } from "./api-error";
import { createAppBook, type AppBook } from "./apps/app-book";
import { helloRoutes } from "./capabilities/hello";
import { UNKNOWN_HOST, type HostFacts } from "./capabilities/host-facts";
import { statusRoutes } from "./capabilities/status";
import { chatRoutes } from "./chat/chat-routes";
import { createConversationBook, type ConversationStore } from "./chat/conversations";
import { createConnectRequests, type ConnectRequests } from "./connect/connect-requests";
import { connectRoutes, disconnectRoutes } from "./connect/connect-routes";
import { proveRoutes } from "./connect/prove";
import { checkCaller, checkLocal, sendError } from "./http";
import { modelRoutes } from "./models";
import { rememberFlowProject, type FlowProjectStore } from "./pictures/flow-project";
import { pictureRoutes } from "./pictures/picture-routes";
import { createProjectBook, type ProjectStore } from "./projects/project-book";
import { projectRoutes } from "./projects/project-routes";
import { createRequestBook, type RequestTimes } from "./requests/request-book";
import { requestRoutes } from "./requests/request-routes";
import { findRoute } from "./route";
import { createRunAnswerer } from "./run-answerer";

export interface ApiDoor {
  activity: () => ApiActivity;
  /** Also stops every request that still runs or waits. */
  close: () => Promise<void>;
  port: number;
  /** Stops the request that runs now. */
  stop: () => void;
}

export interface ApiOptions {
  /** The connected apps. Without them, only apps that connect while it runs. */
  apps?: AppBook | undefined;
  /** Who asks for a connection. The host answers there. */
  connectRequests?: ConnectRequests | undefined;
  conversations?: ConversationStore | undefined;
  /** Where the Flow project of the API is kept. */
  flowProject?: FlowProjectStore | undefined;
  /** The program that listens. It is named when the port is taken. */
  hostName: string;
  /** What the program around the API tells about itself. */
  host?: HostFacts | undefined;
  /** The side of the line for requests of programs. */
  jobs: JobDoor;
  /** Runs when a request starts, goes on or ends. */
  onActivity?: (() => void) | undefined;
  port: number;
  /** Where the named Flow projects are kept. */
  projects?: ProjectStore | undefined;
  /** Changes how long requests with an id are kept. */
  requestTimes?: RequestTimes | undefined;
  token: string;
}

/**
 * Serves an OpenAI-style API to programs on this computer that have a key. Rejects when the port
 * is taken.
 */
export const serveApi = ({
  apps = createAppBook(),
  connectRequests = createConnectRequests(),
  conversations,
  flowProject,
  host = UNKNOWN_HOST,
  hostName,
  jobs,
  onActivity,
  port,
  projects,
  requestTimes,
  token,
}: ApiOptions): Promise<ApiDoor> => {
  const activity = createActivity(onActivity);
  let isClosing = false;
  const requests = createRequestBook(requestTimes);
  const projectBook = createProjectBook(projects);
  const answer = createRunAnswerer({ activity, isClosing: () => isClosing, requests });

  const openRoutes = [
    ...helloRoutes(hostName, host),
    ...connectRoutes({ apps, requests: connectRequests }),
    ...proveRoutes(apps, token),
  ];
  const keyedRoutes = [
    ...modelRoutes,
    ...chatRoutes({ answer, books: createConversationBook(conversations), jobs }),
    ...pictureRoutes({
      answer,
      jobs,
      project: rememberFlowProject(flowProject),
      projects: projectBook,
    }),
    ...projectRoutes(projectBook),
    ...requestRoutes(requests),
    ...statusRoutes(host, activity.read),
    ...disconnectRoutes(apps),
  ];

  const route = async (
    request: IncomingMessage,
    response: ServerResponse,
    listening: number,
  ): Promise<void> => {
    checkLocal(request, listening);
    const { pathname } = new URL(request.url ?? "/", `http://${APP_HOST}`);
    const open = findRoute(openRoutes, request, response, pathname);
    if (open) {
      await open();
      return;
    }
    // Before the address is looked at, so that a caller without a key learns nothing.
    const caller = checkCaller(request, token, apps);
    const keyed = findRoute(keyedRoutes, request, response, pathname);
    if (!keyed) {
      throw new ApiError("not_found", "There is no such address.");
    }
    await keyed(caller);
  };

  const server = createServer((request, response) => {
    const address = server.address();
    const listening = typeof address === "object" && address ? address.port : port;
    route(request, response, listening).catch((error: unknown) => {
      if (!response.headersSent) {
        sendError(response, toApiError(error));
      }
    });
  });

  const close = async (): Promise<void> => {
    isClosing = true;
    const closed = new Promise((resolve) => server.close(resolve));
    activity.stopAll();
    // So that the callers that wait get the error before their connections close.
    await new Promise((resolve) => setImmediate(resolve));
    server.closeAllConnections();
    await closed;
  };

  return new Promise((resolve, reject) => {
    server.once("error", (error) => {
      reject(portProblem(error, port, hostName));
    });
    server.listen(port, APP_HOST, () => {
      const address = server.address();
      resolve({
        activity: activity.read,
        close,
        port: typeof address === "object" && address ? address.port : port,
        stop: activity.stop,
      });
    });
  });
};
