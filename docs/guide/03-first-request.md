# Your first request

Get a key first ([connect](02-connect-an-app.md), or by hand). Chrome must be open and the extension
paired.

- The chat model is `gemini-web`, the picture model `flow-image`.
- Ask Gemini to answer **in one code block**: only the longest code block of its answer comes back.
- **One job runs at a time**, and a picture can take minutes. Use a timeout of 30 minutes and
  **no repeats**: a request that may have reached Google must not be sent again.
- A picture can wait for you to press a button in Flow.
- **JSON schemas and tools are not supported.**

## TypeScript

With the `openai` package:

<!-- example: typescript/first-request.ts -->

```ts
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
```

## Python

With the standard library only:

<!-- example: python/first-request.py -->

```py
"""One chat message and one picture. Run: TABGATE_KEY=<your key> python first-request.py"""

import base64
import json
import os
import urllib.error
import urllib.request

ADDRESS = os.environ.get("TABGATE_URL", "http://127.0.0.1:47652")
KEY = os.environ["TABGATE_KEY"]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def post(path, body):
    headers = {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"}
    request = urllib.request.Request(ADDRESS + path, json.dumps(body).encode(), headers)
    # A long timeout and no repeats: a request can have reached Google.
    try:
        with OPENER.open(request, timeout=1800) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise SystemExit(error.read().decode())


message = "Write a haiku about rain. Answer in one code block."
chat = post(
    "/v1/chat/completions",
    {"model": "gemini-web", "messages": [{"role": "user", "content": message}]},
)
print(chat["choices"][0]["message"]["content"])

picture = post(
    "/v1/images/generations",
    {"model": "flow-image", "prompt": "A red boat on calm water", "size": "1024x1536"},
)
name = f"picture.{picture['output_format']}"
with open(name, "wb") as file:
    file.write(base64.b64decode(picture["data"][0]["b64_json"]))
print(f"Saved {name}")
```

The `openai` package works too: `OpenAI(base_url="http://127.0.0.1:47652/v1", api_key="<your key>",
timeout=1800, max_retries=0)`.

## curl

<!-- example: curl/first-request.sh -->

```sh
#!/usr/bin/env bash
# One chat message and one picture. Run: TABGATE_KEY=<your key> bash first-request.sh
set -euo pipefail
url="${TABGATE_URL:-http://127.0.0.1:47652}"
auth="Authorization: Bearer ${TABGATE_KEY:?Set TABGATE_KEY to the key of your program}"

# No --retry: a request can have reached Google.
curl --silent --show-error --fail-with-body --max-time 1800 "$url/v1/chat/completions" \
  -H "$auth" -H "Content-Type: application/json" \
  -d '{"model":"gemini-web","messages":[{"role":"user","content":"Write a haiku about rain. Answer in one code block."}]}'
echo

curl --silent --show-error --fail-with-body --max-time 1800 "$url/v1/images/generations" \
  -H "$auth" -H "Content-Type: application/json" -o picture.json \
  -d '{"model":"flow-image","prompt":"A red boat on calm water","size":"1024x1536"}'
sed -n 's/.*"b64_json":"\([^"]*\)".*/\1/p' picture.json | base64 -d >picture.png
echo "Saved picture.png"
```
