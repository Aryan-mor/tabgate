import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  fakePng,
  startFakeExtension,
  TOKEN,
  type FakeExtension,
  type FakeVideo,
} from "../fake-extension";
import { testCall, type TestAnswer } from "../test-call";
import { toWireJson } from "../wire";
import { createVideoBudget } from "./video-budget";
import { createVideoStore } from "./video-store";

const answerSchema = z.object({
  credits: z.number(),
  data: z.tuple([z.object({ bytes: z.number(), path: z.string() })]),
});

const dataUrl = (mark: number): string =>
  `data:image/png;base64,${Buffer.from(fakePng(768, 1376, mark).bytes).toString("base64")}`;

const video = {
  allowCredits: true,
  imageUrl: dataUrl(1),
  model: "flow-video",
  prompt: "The boat drifts away",
};

let folder: string;
let fake: FakeExtension;
let limit: number;

const start = async (timeoutMs?: number): Promise<void> => {
  fake = await startFakeExtension({
    videos: {
      budget: createVideoBudget(() => limit),
      store: createVideoStore(folder),
      timeoutMs,
    },
  });
};

/** A new server with the same folder, as after a restart of the program. */
const restart = async (timeoutMs?: number): Promise<void> => {
  await fake.door.close();
  await start(timeoutMs);
};

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), "tabgate-videos-"));
  limit = 10;
  await start();
});

afterEach(async () => {
  await fake.door.close();
  rmSync(folder, { force: true, recursive: true });
});

/** The body with the field names of the API, which are in snake_case. */
const wire = (fields: object): unknown => JSON.parse(toWireJson(fields));

const make = (id: string, fields: object = video): Promise<TestAnswer> =>
  testCall(fake.door.port, "/v1/videos/generations", {
    body: wire(fields),
    headers: { "x-tabgate-request-id": id },
    key: TOKEN,
    method: "POST",
  });

const get = (url: string): Promise<TestAnswer> => testCall(fake.door.port, url, { key: TOKEN });

const asked = (count = 1): Promise<FakeVideo> =>
  vi.waitFor(() => {
    expect(fake.videos).toHaveLength(count);
    const last = fake.videos.at(-1);
    if (!last) {
      throw new Error("No video was asked for.");
    }
    return last;
  });

const codeOf = ({ body }: TestAnswer): string =>
  z.object({ error: z.object({ code: z.string() }) }).parse(body).error.code;

describe("a video", () => {
  it("is made from both frames and saved as a file", async () => {
    const id = randomUUID();
    const answer = await make(id, { ...video, endImageUrl: dataUrl(2) });
    expect(answer.status).toBe(200);
    const { credits, data } = answerSchema.parse(answer.body);
    expect(credits).toBe(10);
    expect(data[0].path).toBe(path.resolve(folder, "setup", `${id}.mp4`));
    expect(readFileSync(data[0].path)).toHaveLength(data[0].bytes);
    const [made] = fake.videos;
    expect(made?.order.request.prompt).toBe(video.prompt);
    expect(made?.frames.map(({ bytes }) => bytes[32])).toEqual([1, 2]);
    const status = (await get("/tabgate/v1/status")).body;
    expect(status).toMatchObject({ models: { video: "flow-video" }, videos: { used: 1 } });
    expect(status).toHaveProperty("videos.max_per_run", 10);
  });

  it("can come as a form with files", async () => {
    const form = new FormData();
    form.set("allow_credits", "true");
    form.set("prompt", video.prompt);
    form.set("image", new Blob([fakePng().bytes], { type: "image/png" }), "start.png");
    const response = await fetch(`${fake.url}/videos/generations`, {
      body: form,
      headers: { authorization: `Bearer ${TOKEN}`, "x-tabgate-request-id": randomUUID() },
      method: "POST",
    });
    expect(response.status).toBe(200);
    expect(fake.videos[0]?.frames).toHaveLength(1);
  });

  it.each([
    ["without allow_credits", { ...video, allowCredits: undefined }, "credits_not_allowed"],
    ["with allow_credits false", { ...video, allowCredits: false }, "credits_not_allowed"],
    ["of another length", { ...video, seconds: 4 }, "unsupported_parameter"],
    ["of another shape", { ...video, aspectRatio: "16:9" }, "unsupported_parameter"],
    ["without a start frame", { ...video, imageUrl: undefined }, "invalid_request"],
    [
      "with only an end frame",
      { ...video, endImageUrl: dataUrl(2), imageUrl: "" },
      "invalid_request",
    ],
  ])("is not sent %s", async (_name, body, code) => {
    expect(codeOf(await make(randomUUID(), body))).toBe(code);
    expect(fake.videos).toHaveLength(0);
  });

  it("is not sent without a request id", async () => {
    const answer = await testCall(fake.door.port, "/v1/videos/generations", {
      body: wire(video),
      key: TOKEN,
      method: "POST",
    });
    expect(codeOf(answer)).toBe("invalid_request");
    expect(fake.videos).toHaveLength(0);
  });
});

describe("the limit of videos", () => {
  it("stops a video before anything is sent", async () => {
    limit = 1;
    expect((await make(randomUUID())).status).toBe(200);
    const refused = await make(randomUUID());
    expect(refused.status).toBe(403);
    expect(codeOf(refused)).toBe("video_limit");
    expect(refused.headers["x-should-retry"]).toBe("false");
    expect(fake.videos).toHaveLength(1);
  });

  it("also stops a video that waited in line", async () => {
    limit = 1;
    fake.pace = "preparing";
    const first = make(randomUUID());
    const second = make(randomUUID());
    fake.makeVideo(await asked());
    expect((await first).status).toBe(200);
    expect(codeOf(await second)).toBe("video_limit");
    expect(fake.videos).toHaveLength(1);
  });

  it("gets the video back when Flow's button was not pressed", async () => {
    limit = 1;
    fake.pace = "preparing";
    const id = randomUUID();
    const failed = make(id);
    fake.failVideo(await asked(), "page", "The Start button is missing.");
    expect(codeOf(await failed)).toBe("page_failed");
    expect((await get(`/tabgate/v1/videos/${id}`)).status).toBe(404);
    fake.pace = "answer";
    expect((await make(randomUUID())).status).toBe(200);
  });
});

describe("a failure of Flow after the button was pressed", () => {
  const PROBLEM = "This prompt might violate our policies about prominent people.";

  const failAfterPress = async (id: string): Promise<TestAnswer> => {
    fake.pace = "preparing";
    const answer = make(id);
    const sent = await asked();
    fake.videoStep(sent, "making");
    fake.failVideo(sent, "policy", PROBLEM);
    return answer;
  };

  it("comes back with Flow's own words and is never sent again", async () => {
    const id = randomUUID();
    const first = await failAfterPress(id);
    expect(first.status).toBe(422);
    expect(first.body).toMatchObject({ error: { code: "flow_policy", message: PROBLEM } });
    expect((await make(id)).body).toMatchObject({ error: { code: "flow_policy" } });
    await restart();
    expect((await make(id)).body).toMatchObject({ error: { message: PROBLEM } });
    expect((await get(`/tabgate/v1/videos/${id}`)).body).toMatchObject({
      error: { code: "flow_policy" },
      status: "failed",
    });
    expect(fake.videos).toHaveLength(0);
  });
});

describe("a request id", () => {
  it("gives the saved video again after a restart, without paying", async () => {
    const id = randomUUID();
    const first = answerSchema.parse((await make(id)).body);
    await restart();
    const again = answerSchema.parse((await make(id)).body);
    expect(again.data).toEqual(first.data);
    expect(fake.videos).toHaveLength(0);
    expect((await get(`/tabgate/v1/videos/${id}`)).body).toMatchObject({
      path: first.data[0].path,
      status: "done",
    });
    expect(codeOf(await make(id, { ...video, prompt: "Another" }))).toBe("request_id_used");
  });

  it("is not sent again when Chrome was lost, also after a restart", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    const lost = make(id);
    await asked();
    fake.extension.closed();
    expect(codeOf(await lost)).toBe("page_failed");
    // The press may have happened just before the loss, so it counts as sent.
    expect((await get(`/tabgate/v1/requests/${id}`)).body).toMatchObject({ sent: true });
    await restart();
    expect(codeOf(await make(id))).toBe("request_id_used");
    expect((await get(`/tabgate/v1/videos/${id}`)).body).toMatchObject({ status: "sent" });
    expect(fake.videos).toHaveLength(0);
  });
});

describe("a stuck video", () => {
  it("is given up with a clear error", async () => {
    await restart(20);
    fake.pace = "preparing";
    const id = randomUUID();
    const answer = make(id);
    const sent = await asked();
    fake.videoStep(sent, "making");
    expect(codeOf(await answer)).toBe("flow_timeout");
    expect(fake.stopped).toContain(sent.order.id);
  });

  it("does not take a file that is not an mp4", async () => {
    fake.pace = "preparing";
    const id = randomUUID();
    const answer = make(id);
    fake.makeVideo(await asked(), { bytes: new Uint8Array(16), mediaType: "video/mp4" });
    expect(codeOf(await answer)).toBe("page_failed");
    expect(existsSync(path.join(folder, "setup", `${id}.mp4`))).toBe(false);
  });
});

describe("a warning of Flow", () => {
  it("locks Flow", async () => {
    fake.pace = "preparing";
    const answer = make(randomUUID());
    const { order } = await asked();
    fake.extension.receive({
      code: "page",
      id: order.id,
      isWarning: true,
      problem: "Unusual activity",
      type: "videoFailed",
    });
    expect(codeOf(await answer)).toBe("site_warning");
    expect(codeOf(await make(randomUUID()))).toBe("site_warning");
    expect(fake.videos).toHaveLength(1);
  });
});
