import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ApiError, ERROR_CODES } from "@packages/bridge/api/api-error";
import { createAppBook } from "@packages/bridge/api/apps/app-book";
import { UNKNOWN_HOST } from "@packages/bridge/api/capabilities/host-facts";
import { createConnectRequests } from "@packages/bridge/api/connect/connect-requests";
import { createProjectBook } from "@packages/bridge/api/projects/project-book";
import { createRoutes, type RouteParts } from "@packages/bridge/api/routes";

const readGuide = (name: string): string =>
  readFileSync(new URL(`../guide/${name}`, import.meta.url), "utf8");

/** Parts that are only needed to list the routes. None of them is called. */
const unused = (): never => {
  throw new Error("Not used to list routes.");
};
const parts: RouteParts = {
  activity: unused,
  answer: unused,
  apps: createAppBook(),
  books: { forApp: unused } as unknown as RouteParts["books"],
  connectRequests: createConnectRequests(),
  flowProject: { read: unused, write: unused },
  host: UNKNOWN_HOST,
  hostName: "tabgate",
  jobs: { start: unused },
  projects: createProjectBook(),
  requests: { find: unused, open: unused },
  token: "",
};

/** A path as the reference writes it, with every variable part as `{}`. */
const toTemplate = (path: RegExp | string): string =>
  typeof path === "string"
    ? path
    : path.source
        .replaceAll(String.raw`\/`, "/")
        .replaceAll(/\([^)]*\)/g, "{}")
        .replaceAll(/[$^]/g, "");

describe("the reference", () => {
  it("has every route of the API and no other", () => {
    const { keyed, open } = createRoutes(parts);
    const inCode = [...open, ...keyed].map(({ method, path }) => `${method} ${toTemplate(path)}`);
    const headings = readGuide("10-reference.md").matchAll(/^### `([A-Z]+ \S+)`$/gm);
    const inGuide = [...headings].map(([, route = ""]) => route.replaceAll(/\{\w+\}/g, "{}"));
    expect(inGuide.toSorted()).toEqual(inCode.toSorted());
  });

  it("has every error code, with its status and whether it may be repeated", () => {
    const rows = readGuide("08-errors-and-limits.md").matchAll(
      /^\| `(\w+)`\s+\| (\d{3})\s+\| (yes|no)\s+\|/gm,
    );
    const inGuide = [...rows].map(([, code, status, retry]) => `${code} ${status} ${retry}`);
    const inCode = ERROR_CODES.map((code) => {
      const { isRepeatable, status } = new ApiError(code, "");
      return `${code} ${status} ${isRepeatable ? "yes" : "no"}`;
    });
    expect(inGuide.toSorted()).toEqual(inCode.toSorted());
  });
});
