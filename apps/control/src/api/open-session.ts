import { sessionAnswerSchema } from "@packages/control-api/requests";

export const TOKEN_KEY = "tabgate-session";
const TICKET = /^#ticket=([\w-]+)(?:&|$)/;

export interface PageWindow {
  fetch: typeof fetch;
  history: Pick<History, "replaceState">;
  location: Pick<Location, "hash" | "pathname">;
  sessionStorage: Pick<Storage, "getItem" | "removeItem" | "setItem">;
}

/**
 * The token of this tab: a new one for the ticket in the address, else the saved one. No cookie,
 * because a browser shares cookies between all ports of this computer.
 */
export const openSession = async (page: PageWindow): Promise<string | undefined> => {
  const ticket = TICKET.exec(page.location.hash)?.[1];
  if (ticket) {
    // Used once, so it does not stay in the address or the history.
    page.history.replaceState(null, "", page.location.pathname);
    const response = await page.fetch("/control/session", {
      body: JSON.stringify({ ticket }),
      method: "POST",
    });
    if (response.ok) {
      const { token } = sessionAnswerSchema.parse(await response.json());
      page.sessionStorage.setItem(TOKEN_KEY, token);
      return token;
    }
  }
  return page.sessionStorage.getItem(TOKEN_KEY) ?? undefined;
};
