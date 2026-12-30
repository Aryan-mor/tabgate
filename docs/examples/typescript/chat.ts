/** Goes on in a chat, three ways: `TABGATE_KEY=<your key> node chat.ts`. */
import OpenAI from "openai";

const ADDRESS = process.env.TABGATE_URL ?? "http://127.0.0.1:47652";
const apiKey = process.env.TABGATE_KEY;
if (!apiKey) {
  throw new Error("Set TABGATE_KEY to the key of your program.");
}
const client = new OpenAI({
  apiKey,
  baseURL: `${ADDRESS}/v1`,
  maxRetries: 0,
  timeout: 30 * 60 * 1000,
});
const model = "gemini-web";

// 1. Chat completions: send the whole history. tabgate finds the Gemini chat that matches it.
const first = { content: "Name a color. Answer in one code block.", role: "user" as const };
const one = await client.chat.completions.create({ messages: [first], model });
const color = one.choices[0]?.message.content ?? "";
const two = await client.chat.completions.create({
  messages: [
    first,
    { content: color, role: "assistant" },
    { content: "Name another one.", role: "user" },
  ],
  model,
});
console.info(two.choices[0]?.message.content);

// 2. Responses: send only what is new.
const start = await client.responses.create({ input: "Name a fruit.", model });
const next = await client.responses.create({
  input: "Name another one.",
  model,
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name in the API
  previous_response_id: start.id,
});
console.info(next.output_text);

// 3. Name the Gemini chat yourself. "new" starts one, and the answer says where it is.
const { response } = await client.chat.completions
  .create(
    { messages: [{ content: "Remember the word tide.", role: "user" }], model },
    { headers: { "X-Tabgate-Chat": "new" } },
  )
  .withResponse();
const chat = response.headers.get("x-tabgate-chat");
if (!chat) {
  throw new Error("No chat was reported.");
}
const again = await client.chat.completions.create(
  { messages: [{ content: "Which word was it?", role: "user" }], model },
  { headers: { "X-Tabgate-Chat": chat } },
);
console.info(`${chat}: ${again.choices[0]?.message.content ?? ""}`);
