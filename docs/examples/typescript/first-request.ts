/** One chat message and one picture: `TABGATE_KEY=<your key> node first-request.ts`. */
import { writeFile } from "node:fs/promises";
import OpenAI from "openai";

const ADDRESS = process.env.TABGATE_URL ?? "http://127.0.0.1:47652";
const apiKey = process.env.TABGATE_KEY;
if (!apiKey) {
  throw new Error("Set TABGATE_KEY to the key of your program.");
}

// No repeats, and a long timeout: a request can have reached Google.
const client = new OpenAI({
  apiKey,
  baseURL: `${ADDRESS}/v1`,
  maxRetries: 0,
  timeout: 30 * 60 * 1000,
});

// Streaming sends the headers at once, so Node does not give up while Gemini writes.
const stream = await client.chat.completions.create({
  messages: [{ content: "Write a haiku about rain. Answer in one code block.", role: "user" }],
  model: "gemini-web",
  stream: true,
});
let answer = "";
for await (const chunk of stream) {
  answer += chunk.choices[0]?.delta.content ?? "";
}
console.info(answer);

// Node gives up after five minutes. For a slow picture use a long request instead.
const picture = await client.images.generate({
  model: "flow-image",
  prompt: "A red boat on calm water",
  size: "1024x1536",
});
const base64 = picture.data?.[0]?.b64_json;
if (!base64) {
  throw new Error("The answer has no picture.");
}
const file = `picture.${picture.output_format ?? "png"}`;
await writeFile(file, Buffer.from(base64, "base64"));
console.info(`Saved ${file}`);
