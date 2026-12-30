/** A picture that you follow instead of waiting: `TABGATE_KEY=<your key> node long-request.ts`. */
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

const ADDRESS = process.env.TABGATE_URL ?? "http://127.0.0.1:47652";
const key = process.env.TABGATE_KEY;
if (!key) {
  throw new Error("Set TABGATE_KEY to the key of your program.");
}
const authorization = { Authorization: `Bearer ${key}` };

const viewSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  revision: z.number(),
  status: z.enum(["waiting", "working", "done", "failed", "cancelled"]),
  step: z.string(),
});
type View = z.output<typeof viewSchema>;
// eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
const resultSchema = z.object({ data: z.tuple([z.object({ b64_json: z.string() })]) });

// Make the id once and keep it. The same id never does the work twice.
const id = randomUUID();
const started = await fetch(`${ADDRESS}/v1/images/generations`, {
  body: JSON.stringify({ model: "flow-image", prompt: "A lighthouse in fog" }),
  headers: {
    ...authorization,
    "Content-Type": "application/json",
    Prefer: "respond-async",
    "X-Tabgate-Request-Id": id,
  },
  method: "POST",
});
if (started.status !== 202) {
  throw new Error(`Nothing started: ${await started.text()}`);
}

const request = `${ADDRESS}/tabgate/v1/requests/${id}`;

/** Asking again is always safe. Sending the picture request again is not. */
const poll = async (after: number): Promise<View> => {
  const response = await fetch(`${request}?after=${after}&wait=20`, { headers: authorization });
  if (!response.ok) {
    throw new Error(`Look in Flow before you ask again: ${await response.text()}`);
  }
  return viewSchema.parse(await response.json());
};

let view = viewSchema.parse(await started.json());
while (view.status === "waiting" || view.status === "working") {
  console.info(`${view.status}: ${view.step}`);
  if (view.step === "waiting_for_press") {
    console.info("Press the arrow button in Flow.");
  }
  await sleep(200);
  view = await poll(view.revision);
}
if (view.status !== "done") {
  throw new Error(view.error?.message ?? view.status);
}

const result = await fetch(`${request}/result`, { headers: authorization });
const [picture] = resultSchema.parse(await result.json()).data;
await writeFile("long-picture.png", Buffer.from(picture.b64_json, "base64"));
console.info("Saved long-picture.png");
