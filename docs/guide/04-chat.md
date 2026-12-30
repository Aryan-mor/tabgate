# Chat

`gemini-web` answers one message at a time, and only text goes to Gemini. The answer is the longest
code block of what Gemini wrote; an answer without one is an error (`page_failed`). A message can be
up to 31,000 characters, counting what tabgate adds.

## Chat completions

`POST /v1/chat/completions` takes the whole history each time. When the messages before the last one
are exactly those of a chat that tabgate knows, only the last one goes to that chat. Otherwise a new
chat gets all of them, with `System:`, `User:` and `Assistant:` in front. The last message must be a
user message with text. `developer` counts as `system`.

## Responses

`POST /v1/responses` takes only what is new, with `previous_response_id` or `conversation` (not
both). `instructions` go with the message. `previous_response_id` must be the newest response of its
chat, because a Gemini chat cannot branch (`conversation_moved_on`).

## Conversations

`POST /v1/conversations` makes a conversation and `GET /v1/conversations/{id}` reads it. With
`metadata.gemini_chat` set to `/app/<id>` it takes over a Gemini chat. A conversation starts empty.

## Streaming

`stream: true` works for both. The connection stays alive with comments while Gemini writes, and the
text comes in one piece at the end. An error arrives as an event in the stream.

## Name the chat yourself

The header `X-Tabgate-Chat` is `new` or `/app/<id>`. All given messages go to that chat, and no
history is matched. If the chat is gone, Gemini opens another one, the request **does not fail**, and
the answer names the new chat in the response header `X-Tabgate-Chat` (or in `gemini_chat` for a
[long request](06-long-requests.md)). Keep the new path. It cannot be combined with `conversation`
or `previous_response_id`. Without the header, a chat that Gemini replaced gives
`conversation_not_found`: send the messages again.

## Not supported

Tools and functions, `n` above 1, `response_format` of type `json_schema`, and pictures or files
inside a message. Settings that the pages do not have, such as `temperature`, are ignored. There is
no usage count.

## Example

<!-- example: typescript/chat.ts -->

```ts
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
```
