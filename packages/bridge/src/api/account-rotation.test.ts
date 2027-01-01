import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flowProjectPathSchema } from "@packages/protocol/flow-project";
import {
  fakePng,
  startFakeExtension,
  TOKEN,
  type FakeExtension,
  type FakePicture,
  type FakeVideo,
} from "./fake-extension";
import { createFlowProjectFile } from "./pictures/flow-project";
import { testCall, type TestAnswer } from "./test-call";
import { createVideoBudget, type VideoBudget } from "./videos/video-budget";
import { createVideoStore } from "./videos/video-store";
import { toWireJson } from "./wire";

const A = "a@example.com";
const B = "b@example.com";

let folder: string;
let fake: FakeExtension;
let allowed: string[];
let budget: VideoBudget;

const start = async (): Promise<void> => {
  budget = createVideoBudget();
  fake = await startFakeExtension({
    flowProject: createFlowProjectFile(path.join(folder, "project.json")),
    host: { chromeState: () => "connected", readAccounts: () => allowed, version: "1.0.0" },
    videos: { budget, store: createVideoStore(path.join(folder, "videos")) },
  });
  fake.pace = "preparing";
};

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), "tabgate-rotation-"));
  allowed = [A, B];
  await start();
});

afterEach(async () => {
  await fake.door.close();
  rmSync(folder, { force: true, recursive: true });
});

const draw = (accounts?: string): Promise<TestAnswer> =>
  testCall(fake.door.port, "/v1/images/generations", {
    body: { prompt: "A paper boat" },
    headers: { ...(accounts && { "x-tabgate-accounts": accounts }) },
    key: TOKEN,
    method: "POST",
  });

const dataUrl = `data:image/png;base64,${Buffer.from(fakePng().bytes).toString("base64")}`;

const film = (id: string = randomUUID()): Promise<TestAnswer> =>
  testCall(fake.door.port, "/v1/videos/generations", {
    body: JSON.parse(
      toWireJson({ allowCredits: true, imageUrl: dataUrl, prompt: "The boat drifts" }),
    ) as unknown,
    headers: { "x-tabgate-request-id": id },
    key: TOKEN,
    method: "POST",
  });

const pictureAt = async (index: number): Promise<FakePicture> =>
  vi.waitFor(() => {
    const picture = fake.pictures[index];
    if (!picture) {
      throw new Error("No picture was asked for yet.");
    }
    return picture;
  });

const videoAt = async (index: number): Promise<FakeVideo> =>
  vi.waitFor(() => {
    const video = fake.videos[index];
    if (!video) {
      throw new Error("No video was asked for yet.");
    }
    return video;
  });

const orders = () =>
  fake.pictures.map(({ order: { accounts, flowProject } }) => [accounts, flowProject]);

const usedUp = () => fake.usedUp.list().map(({ account }) => account);

const codeOf = ({ body }: TestAnswer): unknown => (body as { error: { code: string } }).error.code;

/** As the page does when Flow opened this project. */
const open = (picture: FakePicture, project: string): void => {
  const path = flowProjectPathSchema.parse(project);
  fake.extension.receive({ id: picture.order.id, path, type: "flowProjectOpened" });
};

describe("the usage limit of an account", () => {
  it("moves a picture to the next account, each with its own project", async () => {
    const answer = draw();
    const first = await pictureAt(0);
    open(first, "/project/of-a");
    fake.refuseAccount(first);
    const second = await pictureAt(1);
    const flowProject = flowProjectPathSchema.parse("/project/of-b");
    fake.make({ ...second, order: { ...second.order, flowProject } });
    expect((await answer).status).toBe(200);
    expect(orders()).toEqual([
      [[A], "new"],
      [[B], "new"],
    ]);
    expect(usedUp()).toEqual([A]);
    expect(fake.warnings.read("flow")).toBeUndefined();

    // The project of each account is still there after a restart.
    await fake.door.close();
    await start();
    void draw();
    expect((await pictureAt(0)).order.flowProject).toBe("/project/of-a");
    fake.refuseAccount(await pictureAt(0));
    expect((await pictureAt(1)).order.flowProject).toBe("/project/of-b");
  });

  it("stops with a clear error when every account is used up, and sends nothing more", async () => {
    const answer = draw();
    fake.refuseAccount(await pictureAt(0));
    fake.refuseAccount(await pictureAt(1));
    const refused = await answer;
    expect(refused.status).toBe(403);
    expect(codeOf(refused)).toBe("accounts_used_up");
    expect(refused.headers["x-should-retry"]).toBe("false");
    expect(JSON.stringify(refused.body)).toContain(`${A} until`);
    expect(JSON.stringify(refused.body)).toContain(`${B} until`);
    expect(codeOf(await draw())).toBe("accounts_used_up");
    expect(codeOf(await draw(A))).toBe("accounts_used_up");
    expect(fake.pictures.map(({ order }) => order.accounts)).toEqual([[A], [B]]);
    expect(fake.warnings.read("flow")).toBeUndefined();
  });

  it("refuses a waiting request whose accounts were used up meanwhile", async () => {
    allowed = [A];
    const first = draw();
    const picture = await pictureAt(0);
    const second = draw();
    await vi.waitFor(() => {
      expect(fake.door.activity().waiting).toBe(1);
    });
    fake.refuseAccount(picture);
    expect(codeOf(await first)).toBe("accounts_used_up");
    expect(codeOf(await second)).toBe("accounts_used_up");
    expect(fake.pictures).toHaveLength(1);
  });

  it("stays a warning without a list of the person", async () => {
    allowed = [];
    const answer = draw(`${A}, ${B}`);
    fake.refuseAccount(await pictureAt(0));
    expect(codeOf(await answer)).toBe("site_warning");
    expect(fake.warnings.read("flow")).toContain("usage limit");
    expect(fake.pictures).toHaveLength(1);
    expect(usedUp()).toEqual([]);
  });

  it("does not lift any other warning or move past it", async () => {
    const answer = draw();
    fake.failPicture(await pictureAt(0), true);
    expect(codeOf(await answer)).toBe("site_warning");
    expect(fake.pictures).toHaveLength(1);
    expect(usedUp()).toEqual([]);
  });

  it("does not move a picture after the person was asked to press", async () => {
    fake.pace = "pressing";
    const answer = draw();
    fake.refuseAccount(await pictureAt(0));
    expect(codeOf(await answer)).toBe("page_failed");
    expect(fake.pictures).toHaveLength(1);
    expect(usedUp()).toEqual([A]);
  });
});

describe("an account that does not open", () => {
  it("is passed over for this request only", async () => {
    const answer = draw();
    fake.refuseAccount(await pictureAt(0), "notOpen");
    fake.make(await pictureAt(1));
    expect((await answer).status).toBe(200);
    expect(usedUp()).toEqual([]);
    void draw();
    expect((await pictureAt(2)).order.accounts).toEqual([A]);
  });

  it("fails the request when no account opens", async () => {
    const answer = draw();
    fake.refuseAccount(await pictureAt(0), "notOpen");
    fake.refuseAccount(await pictureAt(1), "notOpen");
    expect(codeOf(await answer)).toBe("page_failed");
    expect(fake.pictures).toHaveLength(2);
  });
});

describe("a video at the usage limit", () => {
  it("moves when nothing was charged, and counts once", async () => {
    const answer = film();
    const first = await videoAt(0);
    fake.videoStep(first, "making");
    fake.refuseAccount(first);
    fake.makeVideo(await videoAt(1));
    expect((await answer).status).toBe(200);
    expect(fake.videos.map(({ order }) => order.accounts)).toEqual([[A], [B]]);
    expect(budget.used()).toBe(1);
    expect(usedUp()).toEqual([A]);
  });

  it("costs nothing and keeps its id free when every account is used up", async () => {
    const id = randomUUID();
    const answer = film(id);
    const first = await videoAt(0);
    fake.videoStep(first, "making");
    fake.refuseAccount(first);
    const second = await videoAt(1);
    fake.videoStep(second, "making");
    fake.refuseAccount(second);
    expect(codeOf(await answer)).toBe("accounts_used_up");
    expect(budget.used()).toBe(0);
    const record = await testCall(fake.door.port, `/tabgate/v1/videos/${id}`, { key: TOKEN });
    expect(record.status).toBe(404);
  });

  it("is never pressed for again after the person was asked to press", async () => {
    fake.pace = "pressing";
    const answer = film();
    const video = await videoAt(0);
    fake.videoStep(video, "making");
    fake.refuseAccount(video);
    expect(codeOf(await answer)).toBe("flow_quota");
    expect(fake.videos).toHaveLength(1);
    expect(budget.used()).toBe(1);
  });
});
