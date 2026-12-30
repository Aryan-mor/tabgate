/** A picture from reference pictures: `TABGATE_KEY=<your key> node edit-picture.ts photo.png`. */
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import OpenAI from "openai";

const ADDRESS = process.env.TABGATE_URL ?? "http://127.0.0.1:47652";
const apiKey = process.env.TABGATE_KEY;
const reference = process.argv[2];
if (!apiKey || !reference) {
  throw new Error("Set TABGATE_KEY and give the path of a picture.");
}
const client = new OpenAI({
  apiKey,
  baseURL: `${ADDRESS}/v1`,
  maxRetries: 0,
  timeout: 30 * 60 * 1000,
});

const edited = await client.images.edit({
  image: createReadStream(reference),
  model: "flow-image",
  prompt: "The same scene at night",
  size: "1536x1024",
});
const base64 = edited.data?.[0]?.b64_json;
if (!base64) {
  throw new Error("The answer has no picture.");
}
const file = `edited.${edited.output_format ?? "png"}`;
await writeFile(file, Buffer.from(base64, "base64"));
console.info(`Saved ${file}`);
