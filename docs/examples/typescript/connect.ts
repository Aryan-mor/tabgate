/** Gets a key that the person allows with one click on tabgate's page: `node connect.ts`. */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

const ADDRESS = process.env.TABGATE_URL ?? "http://127.0.0.1:47652";

const helloSchema = z.object({ object: z.literal("tabgate.hello"), chrome: z.string() });
const openedSchema = z.object({ code: z.string(), id: z.string() });
// eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
const connectedSchema = z.object({ app_id: z.string(), key: z.string() });
const proofSchema = z.object({ proof: z.string() });
const statusSchema = z.object({ warnings: z.array(z.object({ message: z.string() })) });
const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

const read = async (response: Response): Promise<unknown> => {
  const body: unknown = await response.json();
  if (!response.ok) {
    const { code, message } = errorSchema.parse(body).error;
    throw new Error(`${code}: ${message}`);
  }
  return body;
};

const post = (path: string, body: object): Promise<Response> =>
  fetch(`${ADDRESS}${path}`, { body: JSON.stringify(body), method: "POST", redirect: "error" });

// Is tabgate there? No key is needed, and none is sent.
const hello = await fetch(`${ADDRESS}/tabgate/v1/hello`, {
  redirect: "error",
  signal: AbortSignal.timeout(1500),
});
const { chrome } = helloSchema.parse(await read(hello));

// Ask. Only the holder of the verifier can collect the key.
const verifier = randomBytes(32).toString("hex");
const challenge = createHash("sha256").update(verifier).digest("hex");
const asked = await post("/tabgate/v1/connect", { challenge, name: "Example app" });
const { code, id } = openedSchema.parse(await read(asked));
console.info(`Code ${code}. Click Allow on the tabgate page that opened.`);

const redeem = async (): Promise<z.output<typeof connectedSchema>> => {
  for (;;) {
    const response = await post(`/tabgate/v1/connect/${id}/redeem`, { verifier });
    if (response.status !== 202) {
      return connectedSchema.parse(await read(response));
    }
    await sleep(1000);
  }
};
const { app_id: appId, key } = await redeem();

// Check that the server knows the key, before the key is ever sent to it.
const nonce = randomBytes(32).toString("hex");
// eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
const proved = await post("/tabgate/v1/prove", { app_id: appId, nonce });
const { proof } = proofSchema.parse(await read(proved));
if (proof !== createHmac("sha256", key).update(`tabgate-server\n${nonce}`).digest("hex")) {
  throw new Error("This is not your tabgate. The key was not sent.");
}

const status = await fetch(`${ADDRESS}/tabgate/v1/status`, {
  headers: { Authorization: `Bearer ${key}` },
  redirect: "error",
});
const { warnings } = statusSchema.parse(await read(status));

// Keep `key` and `appId` in the secret store of your system. Do not print or log the key.
console.info(`Connected as app ${appId}. Chrome: ${chrome}. Warnings: ${warnings.length}.`);
