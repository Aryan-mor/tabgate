import { describe, expect, it, vi } from "vitest";
import { createControlApi, SessionEndedError } from "./control-api";
import { openSession, TOKEN_KEY, type PageWindow } from "./open-session";
import { readShownWarning } from "./shown-warning";

const answer = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(() => Promise.resolve(Response.json(body, { status })));

const page = (hash: string, fetcher: typeof fetch) => {
  const saved = new Map<string, string>();
  const window: PageWindow = {
    fetch: fetcher,
    history: { replaceState: vi.fn() },
    location: { hash, pathname: "/" },
    sessionStorage: {
      getItem: (key) => saved.get(key) ?? null,
      removeItem: (key) => saved.delete(key),
      setItem: (key, value) => saved.set(key, value),
    },
  };
  return { saved, window };
};

describe("session of the page", () => {
  it("trades the ticket and removes it from the address", async () => {
    const fetcher = answer(200, { token: "abc" });
    const { saved, window } = page("#ticket=123", fetcher);
    expect(await openSession(window)).toBe("abc");
    expect(saved.get(TOKEN_KEY)).toBe("abc");
    expect(window.history.replaceState).toHaveBeenCalledWith(null, "", "/");
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("trades a ticket that comes with a warning to show", async () => {
    const fetcher = answer(200, { token: "abc" });
    const hash = "#ticket=123&warning=flow";
    expect(await openSession(page(hash, fetcher).window)).toBe("abc");
    expect(fetcher.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ ticket: "123" }));
    expect(readShownWarning(hash)).toBe("flow");
    expect(readShownWarning("#ticket=123")).toBeUndefined();
  });

  it("has no session without a ticket or with a used one", async () => {
    const fetcher = answer(401, {});
    expect(await openSession(page("", fetcher).window)).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
    expect(await openSession(page("#ticket=old", fetcher).window)).toBeUndefined();
  });

  it("sends the token in a header and knows when it ended", async () => {
    const fetcher = answer(401, {});
    await expect(createControlApi("abc", fetcher).shutdown()).rejects.toBeInstanceOf(
      SessionEndedError,
    );
    expect(fetcher.mock.calls[0]?.[1]?.headers).toEqual({ authorization: "Bearer abc" });
  });

  it("passes on what the program says about a failure", async () => {
    const fetcher = answer(409, { error: { message: "There is a newer warning." } });
    await expect(createControlApi("abc", fetcher).unlock("flow", "a")).rejects.toThrow("newer");
  });
});
