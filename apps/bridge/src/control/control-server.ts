import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { ApiError, toApiError } from "@packages/bridge/api/api-error";
import { sendError } from "@packages/bridge/api/http";
import { findRoute } from "@packages/bridge/api/route";
import { portProblem } from "@packages/bridge/port-problem";
import type { Site } from "@packages/bridge/warnings/warning-lock";
import { sessionRequestSchema } from "@packages/control-api/requests";
import { APP_HOST } from "@packages/protocol/address";
import { controlRoutes, readControlBody, sendControlJson } from "./control-routes";
import {
  checkController,
  checkSource,
  requireOwnPage,
  setSecurityHeaders,
} from "./control-security";
import type { Controlled } from "./control-view";
import type { OpenPage } from "./open-page";
import { createSessions } from "./session";
import { readStaticFiles } from "./static-files";

export interface ControlServerOptions {
  /** The token of the commands of this user. */
  cliToken: string;
  controlled: Controlled;
  openPage: OpenPage;
  /** Where the built control page is. */
  pageFolder: string;
  port: number;
}

export interface ControlServer {
  close: () => Promise<void>;
  port: number;
  /**
   * Opens the control page with a ticket. `byPerson` also takes connection requests again, and
   * `warning` is the site whose warning the page scrolls to.
   */
  showPage: (byPerson: boolean, warning?: Site) => Promise<void>;
}

/** The page and the commands that control the program. Only this computer reaches it. */
export const serveControl = ({
  cliToken,
  controlled,
  openPage,
  pageFolder,
  port,
}: ControlServerOptions): Promise<ControlServer> => {
  const sessions = createSessions();
  const files = readStaticFiles(pageFolder);
  let listening = port;

  const showPage = async (byPerson: boolean, warning?: Site): Promise<void> => {
    const ticket = sessions.issueTicket(byPerson);
    const shown = warning ? `&warning=${warning}` : "";
    await openPage(`http://${APP_HOST}:${listening}/#ticket=${ticket}${shown}`);
  };

  const routes = controlRoutes({ controlled, showPage });

  const startSession = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    requireOwnPage(request, listening);
    const { ticket } = await readControlBody(request, sessionRequestSchema);
    const session = sessions.redeem(ticket);
    if (!session) {
      throw new ApiError("invalid_api_key", "Open the control page again with `tabgate open`.");
    }
    if (session.byPerson) {
      controlled.connectRequests.reset();
    }
    sendControlJson(response, { token: session.token });
  };

  const route = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    setSecurityHeaders(response);
    checkSource(request, listening);
    const { pathname } = new URL(request.url ?? "/", `http://${APP_HOST}`);
    const file = request.method === "GET" ? files.get(pathname) : undefined;
    if (file) {
      response.writeHead(200, { "Content-Type": file.type });
      response.end(file.body);
      return;
    }
    if (request.method === "POST" && pathname === "/control/session") {
      await startSession(request, response);
      return;
    }
    const controller = checkController(request, listening, sessions, cliToken);
    const found = findRoute(routes, request, response, pathname);
    if (!found) {
      throw new ApiError("not_found", "There is no such address.");
    }
    await found(controller);
  };

  const server = createServer((request, response) => {
    route(request, response).catch((error: unknown) => {
      if (!response.headersSent) {
        sendError(response, toApiError(error));
      }
    });
  });

  const close = async (): Promise<void> => {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
  };

  return new Promise((resolve, reject) => {
    server.once("error", (error) => {
      reject(portProblem(error, port, "tabgate"));
    });
    server.listen(port, APP_HOST, () => {
      const address = server.address();
      listening = typeof address === "object" && address ? address.port : port;
      resolve({ close, port: listening, showPage });
    });
  });
};
