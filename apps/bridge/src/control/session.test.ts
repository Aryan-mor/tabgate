import { describe, expect, it } from "vitest";
import { createSessions, TICKET_TTL_MS } from "./session";

describe("sessions", () => {
  it("trades a ticket for a session only once", () => {
    const sessions = createSessions();
    const ticket = sessions.issueTicket(true);
    const session = sessions.redeem(ticket);
    expect(session?.byPerson).toBe(true);
    expect(sessions.isSession(`Bearer ${session?.token ?? ""}`)).toBe(true);
    expect(sessions.redeem(ticket)).toBeUndefined();
  });

  it("refuses a ticket that is too old or unknown", () => {
    let time = 0;
    const sessions = createSessions(() => time);
    const ticket = sessions.issueTicket(false);
    time = TICKET_TTL_MS;
    expect(sessions.redeem(ticket)).toBeUndefined();
    expect(sessions.redeem("guess")).toBeUndefined();
    expect(sessions.isSession("Bearer guess")).toBe(false);
    expect(sessions.isSession(undefined)).toBe(false);
  });
});
