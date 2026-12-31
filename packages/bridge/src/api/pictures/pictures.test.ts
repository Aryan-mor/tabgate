import { createOpenAI } from "@ai-sdk/openai";
import { generateImage } from "ai";
import { APIError, toFile } from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PROMPT_LENGTH } from "@packages/protocol/limits";
import { fakePng, startFakeExtension, TOKEN, type FakeExtension } from "../fake-extension";
import { testCall } from "../test-call";
import { FACE_AWAY_LINE, FLOW_MINORS_MESSAGE } from "./minors";

const model = "flow-image";
const red = fakePng(100, 100, 1);
const blue = fakePng(100, 100, 2);

let fake: FakeExtension;

beforeEach(async () => {
  fake = await startFakeExtension();
});

afterEach(() => fake.door.close());

const failureOf = async (promise: PromiseLike<unknown>): Promise<APIError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof APIError) {
      return error;
    }
    throw error;
  }
  throw new Error("It did not fail.");
};

const pictureCount = (count: number) =>
  vi.waitFor(() => {
    expect(fake.pictures).toHaveLength(count);
  });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const generate = (prompt = "A red boat", options?: { maxRetries?: number; signal?: AbortSignal }) =>
  fake.client.images.generate({ model, prompt }, options);

const decoded = (text: string | undefined): number[] => [...Buffer.from(text ?? "", "base64")];

const upload = ({ bytes }: typeof red) => toFile(bytes, "picture", { type: "image/png" });

const edit = async (signal?: AbortSignal) =>
  fake.client.images.edit(
    { image: await Promise.all([upload(red), upload(blue)]), model, prompt: "Both" },
    { signal },
  );

const dataUrl = ({ bytes }: typeof red): string =>
  `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;

const requested = () => fake.pictures.map(({ order }) => order.request);

/** Sends a request and leaves once the extension got it and the server noticed. */
const leave = async (send: (signal: AbortSignal) => Promise<unknown>): Promise<void> => {
  const controller = new AbortController();
  const failed = expect(send(controller.signal)).rejects.toThrow();
  await pictureCount(1);
  await wait(50);
  controller.abort();
  await failed;
  await wait(100);
};

const makeFirst = (file = fakePng(768, 1376, 9)): void => {
  const [picture] = fake.pictures;
  if (picture) {
    fake.make(picture, file);
  }
};

describe("a picture from a prompt", () => {
  it("comes as base64 with its real size", async () => {
    const result = await fake.client.images.generate({
      model,
      prompt: "A red boat",
      size: "1024x1536",
    });
    expect(decoded(result.data?.[0]?.b64_json)).toEqual([...fakePng(768, 1376, 1).bytes]);
    expect([result.size, result.output_format]).toEqual(["768x1376", "png"]);
    expect(requested()).toEqual([{ prompt: "A red boat", shape: "9:16", size: "1k" }]);
  });

  it("takes the nearest shape and size that Flow has", async () => {
    const wanted = [
      { quality: undefined, size: undefined },
      { quality: undefined, size: "1536x1024" as const },
      { quality: "high" as const, size: "1024x1024" as const },
      { quality: undefined, size: "2048x1152" },
    ];
    for (const { quality, size } of wanted) {
      await fake.client.images.generate({ model, prompt: "A boat", quality, size });
    }
    expect(requested().map(({ shape, size }) => `${shape} ${size}`)).toEqual([
      "1:1 1k",
      "16:9 1k",
      "1:1 2k",
      "16:9 2k",
    ]);
  });

  it("makes one Flow project, also for two first requests at once", async () => {
    await Promise.all([generate("One"), generate("Two")]);
    await generate("Three");
    expect(fake.pictures.map(({ order }) => order.flowProject)).toEqual([
      "new",
      "/project/made",
      "/project/made",
    ]);
  });
});

describe("a picture with reference pictures", () => {
  it("sends the pictures of a form along", async () => {
    await edit();
    const [picture] = fake.pictures;
    expect(picture?.references).toEqual([red, blue]);
    expect(picture?.order.request.prompt).toBe("Both");
  });

  it("takes them as data: addresses in JSON too", async () => {
    await fake.client.images.edit({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
      images: [{ image_url: dataUrl(red) }],
      model,
      prompt: "This one",
    });
    expect(fake.pictures[0]?.references).toEqual([red]);
  });

  it("is made once when a caller that left sends the same form again", async () => {
    fake.pace = "preparing";
    await leave(edit);
    const again = edit();
    await wait(100);
    makeFirst();
    const result = await again;
    expect(decoded(result.data?.[0]?.b64_json)).toEqual([...fakePng(768, 1376, 9).bytes]);
    expect(fake.pictures).toHaveLength(1);
  });
});

describe("a caller that leaves before the button is pressed", () => {
  it.each(["opening", "pressing"] as const)("is cancelled while %s", async (pace) => {
    fake.pace = pace;
    await leave((signal) => generate("A boat", { signal }));
    expect(fake.stopped).toHaveLength(1);
    fake.pace = "answer";
    await generate("A boat");
    expect(fake.pictures).toHaveLength(2);
  });
});

describe("a kept picture that is cancelled after all", () => {
  it("is not given to the next request", async () => {
    fake.pace = "preparing";
    await leave((signal) => generate("A boat", { signal }));
    const controller = new AbortController();
    const failed = expect(generate("A boat", { signal: controller.signal })).rejects.toThrow();
    await wait(100);
    const id = fake.pictures[0]?.order.id ?? "";
    fake.extension.receive({ id, step: "waitingForPress", type: "pictureStep" });
    controller.abort();
    await failed;
    await wait(100);
    fake.pace = "answer";
    await generate("A boat");
    expect(fake.pictures).toHaveLength(2);
  });
});

describe("a picture that fails", () => {
  it("is not tried again, and a warning stops only Flow", async () => {
    fake.pace = "preparing";
    const failed = failureOf(generate());
    await pictureCount(1);
    const [picture] = fake.pictures;
    if (picture) {
      fake.failPicture(picture);
    }
    const error = await failed;
    expect([error.status, error.code]).toEqual([422, "page_failed"]);
    expect(fake.pictures).toHaveLength(1);

    const warned = failureOf(generate("Second"));
    await pictureCount(2);
    const waiting = failureOf(generate("Third", { maxRetries: 0 }));
    await wait(50);
    const [, second] = fake.pictures;
    if (second) {
      fake.failPicture(second, true);
    }
    expect((await warned).code).toBe("site_warning");
    expect((await waiting).code).toBe("site_warning");
    expect((await failureOf(generate())).code).toBe("site_warning");
    expect(fake.pictures).toHaveLength(2);

    fake.pace = "answer";
    const chat = await fake.client.chat.completions.create({
      messages: [{ content: "Hello", role: "user" }],
      model: "gemini-web",
    });
    expect(chat.choices[0]?.message.content).toBe("answer 1");
  });

  it("may be tried again while the extension is away", async () => {
    fake.extension.closed();
    const error = await failureOf(generate());
    expect([error.status, error.code]).toEqual([503, "extension_offline"]);
    expect(error.headers?.get("x-should-retry")).toBeNull();
  });

  it("refuses what it cannot do before anything starts", async () => {
    const image = await upload(red);
    const prompt = "A boat";
    const requests = [
      () => fake.client.images.generate({ model, n: 2, prompt }),
      // eslint-disable-next-line @typescript-eslint/naming-convention, @typescript-eslint/no-deprecated -- a field OpenAI still has
      () => fake.client.images.generate({ model, prompt, response_format: "url" }),
      () => fake.client.images.generate({ model: "gemini-web", prompt }),
      () => fake.client.images.generate({ model, prompt, size: "big" }),
      () => fake.client.images.generate({ model, prompt: "a".repeat(MAX_PROMPT_LENGTH + 1) }),
      () => fake.client.images.edit({ image, mask: image, model, prompt }),
      () =>
        fake.client.images.edit({ image: Array.from({ length: 6 }, () => image), model, prompt }),
      async () =>
        fake.client.images.edit({
          image: await toFile(Buffer.from("text"), "note.png", { type: "image/png" }),
          model,
          prompt,
        }),
      () => fake.client.images.edit({ images: [], model, prompt }),
      () =>
        fake.client.images.edit({
          // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
          images: [{ image_url: "https://example.com/a.png" }],
          model,
          prompt,
        }),
      // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
      () => fake.client.images.edit({ images: [{ file_id: "file_1" }], model, prompt }),
    ];
    const codes = [];
    for (const send of requests) {
      codes.push((await failureOf(send())).code);
    }
    expect(codes).toEqual([
      "unsupported_parameter",
      "unsupported_parameter",
      "model_not_found",
      "invalid_request",
      "invalid_request",
      "unsupported_parameter",
      "invalid_request",
      "invalid_request",
      "invalid_request",
      "unsupported_parameter",
      "unsupported_parameter",
    ]);
    expect(fake.pictures).toHaveLength(0);
  });
});

describe("the minors rule for Flow", () => {
  const minorsRefusal = "Flow doesn't support uploading or referencing photos of minors right now.";

  const postJsonEdit = (body: unknown) =>
    testCall(fake.door.port, "/v1/images/edits", { body, key: TOKEN, method: "POST" });

  it("drops a minor reference in JSON (with or without image_url) and adds description and framing", async () => {
    const place = fakePng(100, 100, 3);
    const answer = await postJsonEdit({
      images: [
        { description: "Sam, small boy in blue jacket", kind: "person", minor: true },
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { image_url: dataUrl(red), kind: "person", minor: true },
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { image_url: dataUrl(place), kind: "place" },
      ],
      model,
      prompt: "Sam (Image 1) and Kai (Image 2) at Image 3.",
    });
    expect(answer.status).toBe(200);
    expect(fake.pictures).toHaveLength(1);
    expect(fake.pictures[0]?.references).toEqual([place]);
    expect(fake.pictures[0]?.order.request.prompt).toContain("Sam, small boy in blue jacket");
    expect(fake.pictures[0]?.order.request.prompt).toContain("at Image 1.");
    expect(fake.pictures[0]?.order.request.prompt).toContain(FACE_AWAY_LINE);
  });

  it("supports minor metadata in multipart forms, both with and without the minor file", async () => {
    const place = fakePng(100, 100, 3);
    const sendForm = async (files: (typeof red)[], references: unknown) => {
      const form = new FormData();
      form.append("model", model);
      form.append("prompt", "At the park");
      form.append("references", JSON.stringify(references));
      for (const file of files) {
        form.append("image", new Blob([file.bytes], { type: "image/png" }), "ref.png");
      }
      return fetch(`http://127.0.0.1:${fake.door.port}/v1/images/edits`, {
        body: form,
        headers: { authorization: `Bearer ${TOKEN}` },
        method: "POST",
      });
    };

    const withFile = await sendForm(
      [red, place],
      [{ description: "Boy in red", kind: "person", minor: true }, { kind: "place" }],
    );
    expect(withFile.status).toBe(200);
    expect(fake.pictures[0]?.references).toEqual([place]);
    expect(fake.pictures[0]?.order.request.prompt).toContain("Boy in red");

    const withoutFile = await sendForm(
      [place],
      [{ description: "Girl in green", kind: "person", minor: true }, { kind: "place" }],
    );
    expect(withoutFile.status).toBe(200);
    expect(fake.pictures[1]?.references).toEqual([place]);
    expect(fake.pictures[1]?.order.request.prompt).toContain("Girl in green");

    const badCount = await sendForm([red, blue], [{ kind: "place" }]);
    expect(badCount.status).toBe(400);
  });

  it("retries once with person references turned into words and succeeds", async () => {
    fake.pace = "preparing";
    const place = fakePng(100, 100, 3);
    const pending = postJsonEdit({
      images: [
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { description: "Maya in red coat", image_url: dataUrl(red), kind: "person" },
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { image_url: dataUrl(place), kind: "place" },
      ],
      model,
      prompt: "Maya (Image 1) at Image 2.",
    });
    await pictureCount(1);
    const [first] = fake.pictures;
    if (first) {
      fake.failPicture(first, false, minorsRefusal);
    }
    await pictureCount(2);
    const [, second] = fake.pictures;
    expect(first?.references).toEqual([red, place]);
    expect(second?.references).toEqual([place]);
    expect(second?.order.request.prompt).toContain("No reference picture: Maya in red coat");
    expect(second?.order.request.prompt).toContain(FACE_AWAY_LINE);
    if (second) {
      fake.make(second);
    }
    const answer = await pending;
    expect(answer.status).toBe(200);
  });

  it("fails with flow_minors_refusal when the retry is also refused", async () => {
    fake.pace = "preparing";
    const place = fakePng(100, 100, 3);
    const pending = postJsonEdit({
      images: [
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { image_url: dataUrl(red), kind: "person" },
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { image_url: dataUrl(place), kind: "place" },
      ],
      model,
      prompt: "A scene",
    });
    await pictureCount(1);
    if (fake.pictures[0]) {
      fake.failPicture(fake.pictures[0], false, minorsRefusal);
    }
    await pictureCount(2);
    if (fake.pictures[1]) {
      fake.failPicture(fake.pictures[1], false, minorsRefusal);
    }
    const answer = await pending;
    expect(answer.status).toBe(422);
    expect(answer.body).toEqual({
      error: {
        code: "flow_minors_refusal",
        message: FLOW_MINORS_MESSAGE,
        param: null,
        type: "invalid_request_error",
      },
    });
  });

  it("skips the retry when it would be identical to the first try", async () => {
    fake.pace = "preparing";
    const pending = failureOf(generate("A child playing"));
    await pictureCount(1);
    if (fake.pictures[0]) {
      fake.failPicture(fake.pictures[0], false, minorsRefusal);
    }
    const error = await pending;
    expect([error.status, error.code, error.message]).toEqual([
      422,
      "flow_minors_refusal",
      `422 ${FLOW_MINORS_MESSAGE}`,
    ]);
    expect(fake.pictures).toHaveLength(1);
  });

  it("does not retry for non-minors errors such as 'a minor defect'", async () => {
    fake.pace = "preparing";
    const pending = postJsonEdit({
      images: [
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { image_url: dataUrl(red), kind: "person" },
      ],
      model,
      prompt: "A scene",
    });
    await pictureCount(1);
    if (fake.pictures[0]) {
      fake.failPicture(fake.pictures[0], false, "The image has a minor defect.");
    }
    const answer = await pending;
    expect(answer.status).toBe(422);
    expect(answer.body).toMatchObject({ error: { code: "page_failed" } });
    expect(fake.pictures).toHaveLength(1);
  });

  it("still refuses external URLs on minor entries", async () => {
    const answer = await postJsonEdit({
      images: [
        // eslint-disable-next-line @typescript-eslint/naming-convention -- a field name of OpenAI
        { image_url: "https://example.com/child.png", minor: true },
      ],
      model,
      prompt: "A scene",
    });
    expect(answer.status).toBe(400);
    expect(answer.body).toMatchObject({ error: { code: "unsupported_parameter" } });
    expect(fake.pictures).toHaveLength(0);
  });
});

describe("the AI SDK", () => {
  const image = () => createOpenAI({ apiKey: TOKEN, baseURL: fake.url }).image(model);

  it("makes a picture with and without reference pictures", async () => {
    const plain = await generateImage({ model: image(), prompt: "A boat", size: "1024x1536" });
    const edited = await generateImage({
      model: image(),
      prompt: { images: [red.bytes, blue.bytes], text: "Both" },
    });
    expect([...plain.image.uint8Array]).toEqual([...fakePng(768, 1376, 1).bytes]);
    expect([...edited.image.uint8Array]).toEqual([...fakePng(768, 1376, 2).bytes]);
    expect(fake.pictures.map(({ references }) => references)).toEqual([[], [red, blue]]);
  });
});
