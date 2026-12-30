import { isAuthorized } from "@packages/bridge/token";
import { randomHex } from "@packages/protocol/proof";

export const TICKET_TTL_MS = 60 * 1000;
const MAX_SESSIONS = 20;

interface Ticket {
  /** A person asked for the page, and not a program or a link. */
  byPerson: boolean;
  expiresAt: number;
}

export interface Sessions {
  isSession: (authorization: string | undefined) => boolean;
  issueTicket: (byPerson: boolean) => string;
  /** Uses up the ticket. Undefined when it is unknown, used or too old. */
  redeem: (ticket: string) => undefined | { byPerson: boolean; token: string };
}

/** The pages that may control the program. Kept in memory, so a restart ends them. */
export const createSessions = (clock: () => number = Date.now): Sessions => {
  const tickets = new Map<string, Ticket>();
  let tokens: string[] = [];

  const dropExpired = (): void => {
    for (const [ticket, { expiresAt }] of tickets) {
      if (clock() >= expiresAt) {
        tickets.delete(ticket);
      }
    }
  };

  return {
    isSession: (authorization) => tokens.some((token) => isAuthorized(authorization, token)),
    issueTicket: (byPerson) => {
      dropExpired();
      const ticket = randomHex();
      tickets.set(ticket, { byPerson, expiresAt: clock() + TICKET_TTL_MS });
      return ticket;
    },
    redeem: (ticket) => {
      dropExpired();
      const known = tickets.get(ticket);
      if (!known) {
        return undefined;
      }
      tickets.delete(ticket);
      const token = randomHex();
      tokens = [...tokens, token].slice(-MAX_SESSIONS);
      return { byPerson: known.byPerson, token };
    },
  };
};
