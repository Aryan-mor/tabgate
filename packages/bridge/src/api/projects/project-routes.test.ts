import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flowProjectPathSchema } from "@packages/protocol/flow-project";
import { startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall, type TestAnswer } from "../test-call";

let fake: FakeExtension;

beforeEach(async () => {
  fake = await startFakeExtension();
});

afterEach(() => fake.door.close());

const project = (name: string, body?: unknown): Promise<TestAnswer> =>
  testCall(fake.door.port, `/tabgate/v1/projects/${name}`, {
    body,
    key: TOKEN,
    method: body === undefined ? "GET" : "PUT",
  });

const draw = (headers: Record<string, string> = {}): Promise<TestAnswer> =>
  testCall(fake.door.port, "/v1/images/generations", {
    body: { model: "flow-image", prompt: `Boat ${fake.pictures.length}` },
    headers,
    key: TOKEN,
    method: "POST",
  });

const projects = () => fake.pictures.map(({ order }) => order.flowProject);

// eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
const flowProject = (path: string | null) => ({ flow_project: path });

describe("named projects", () => {
  it("are set and read", async () => {
    const set = await project("story-1", flowProject("/project/abc"));
    expect(set.body).toEqual({
      ...flowProject("/project/abc"),
      name: "story-1",
      object: "tabgate.project",
    });
    expect((await project("story-1", {})).body).toMatchObject(flowProject("/project/abc"));
    expect((await project("story-1")).body).toMatchObject(flowProject("/project/abc"));
  });

  it.each([
    ["story-1", flowProject("https://example.com")],
    ["a%20b", {}],
  ])("refuse %s with %o", async (name, body) => {
    expect((await project(name, body)).status).toBe(400);
  });

  it("are unknown until named", async () => {
    expect((await project("nothing")).status).toBe(404);
  });

  it("take the pictures that name them, and leave the others where they were", async () => {
    await project("story-1", flowProject("/project/abc"));
    await draw({ "x-tabgate-project": "story-1" });
    await draw({ "x-tabgate-project": "story-2" });
    await draw();
    await draw();
    expect(projects()).toEqual(["/project/abc", "new", "new", "/project/made"]);
    expect((await project("story-2")).body).toMatchObject(flowProject("/project/made"));
  });

  it("keep the project that Flow opened, also when the picture fails", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    await draw({
      prefer: "respond-async",
      "x-tabgate-project": "story-1",
      "x-tabgate-request-id": id,
    });
    await vi.waitFor(() => {
      expect(fake.pictures).toHaveLength(1);
    });
    const [picture] = fake.pictures;
    if (picture) {
      fake.extension.receive({
        id: picture.order.id,
        path: flowProjectPathSchema.parse("/project/other"),
        type: "flowProjectOpened",
      });
      fake.failPicture(picture);
    }
    await vi.waitFor(async () => {
      const view = await testCall(fake.door.port, `/tabgate/v1/requests/${id}`, { key: TOKEN });
      expect(view.body).toMatchObject({ ...flowProject("/project/other"), status: "failed" });
    });
    expect((await project("story-1")).body).toMatchObject(flowProject("/project/other"));
  });
});
