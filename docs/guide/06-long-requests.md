# Long requests

**Do not repeat a request that may have reached Google.** Repeating it makes a second message or
picture. Request ids let you ask what happened instead.

## Request ids

Send `X-Tabgate-Request-Id: <uuid>` with a chat or picture request. Make the id once per piece of
work and save it before you send.

- The same id with the same content does the work **once**, and joins the running or finished job.
- The same id with other content gives `409 request_id_used`.
- A failure that may be repeated (nothing was sent) can be tried again with the same id.
- Ids belong to your program. Another program cannot see them.

## Answer at once

Add `Prefer: respond-async`. It needs a request id and cannot be used with `stream: true`. You get
`202`, `Location: /tabgate/v1/requests/<id>` and the request:

```json
{
  "object": "tabgate.request",
  "id": "3f0c4b1e-8f3a-4c57-9f0e-2d7b8a6c5e41",
  "kind": "picture",
  "status": "working",
  "step": "waiting_for_press",
  "sent": false,
  "revision": 4,
  "flow_project": "/project/abc123",
  "gemini_chat": null,
  "error": null,
  "created_at": 1798617600
}
```

A request that is refused before it starts gets the ordinary error, not `202`.

- `status`: `waiting` (in line), `working`, `done`, `failed`, `cancelled`.
- `step` of a picture: `in_line`, `opening`, `preparing`, `waiting_for_press`, `waiting_for_retry`,
  `making`, `saving`. Tell the person to press the button in Flow at `waiting_for_press`.
- `step` of a chat: `in_line`, `opening`, `preparing`, `answering`.
- `sent: true` means Google may already have it.

## Progress, result and cancel

- `GET /tabgate/v1/requests/{id}?after=<revision>&wait=20` answers when the revision changes, or
  after `wait` seconds (at most 25). There is no event stream.
- `GET /tabgate/v1/requests/{id}/result` gives the same body as the ordinary request, or its error.
  Before the end it gives `409 request_not_finished`.
- `POST /tabgate/v1/requests/{id}/cancel` (or `DELETE /tabgate/v1/requests/{id}`) stops it. It can
  be repeated. If `sent` is `true`, the message or picture may still appear in Google.
- `POST /tabgate/v1/requests/{id}/manual-answer` with `{"answer":"…"}` completes a waiting or
  working chat request with an answer the person pasted themselves (for example after sending or
  reading Gemini manually), and stops the Chrome job. Then read `/result` as usual.

## What is kept

- A request that nobody asked about for 2 minutes is cancelled, unless it was sent.
- Finished results stay 30 minutes, at most 10, in memory only. Fetched ones are dropped first.
- A restart of tabgate, or a new setup key, forgets all ids. Then you get
  `404 request_not_found`: **do not resend by yourself**. Ask the person to look in Gemini or Flow.
- A lost connection while you poll is harmless: ask again.

## Without a request id

If your connection breaks after the message was sent, tabgate keeps the job for 30 minutes and the
identical request (same body, same `X-Tabgate-*` headers) gets its answer instead of sending it
again. Do not rely on this; use an id.

## Examples

<!-- example: typescript/long-request.ts -->

```ts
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
```

<!-- example: python/long-request.py -->

```py
"""A picture that you follow. Run: TABGATE_KEY=<your key> python long-request.py"""

import base64
import json
import os
import time
import urllib.error
import urllib.request
import uuid

ADDRESS = os.environ.get("TABGATE_URL", "http://127.0.0.1:47652")
KEY = os.environ["TABGATE_KEY"]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def call(path, body=None, headers=None):
    headers = {"Authorization": f"Bearer {KEY}", **(headers or {})}
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(ADDRESS + path, data=data, headers=headers)
    try:
        with OPENER.open(request, timeout=60) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        raise SystemExit(f"Look in Flow before you ask again: {error.read().decode()}")


# Make the id once and keep it. The same id never does the work twice.
request_id = str(uuid.uuid4())
status, view = call(
    "/v1/images/generations",
    {"model": "flow-image", "prompt": "A lighthouse in fog"},
    {"Prefer": "respond-async", "X-Tabgate-Request-Id": request_id},
)
assert status == 202

# Asking again is always safe. Sending the picture request again is not.
while view["status"] in ("waiting", "working"):
    print(f"{view['status']}: {view['step']}", flush=True)
    time.sleep(0.2)
    _, view = call(f"/tabgate/v1/requests/{request_id}?after={view['revision']}&wait=20")
if view["status"] != "done":
    raise SystemExit(view["error"]["message"])

_, result = call(f"/tabgate/v1/requests/{request_id}/result")
with open("long-picture.png", "wb") as file:
    file.write(base64.b64decode(result["data"][0]["b64_json"]))
print("Saved long-picture.png")
```

<!-- example: curl/long-request.sh -->

```sh
#!/usr/bin/env bash
# A picture that you follow instead of waiting. Run: TABGATE_KEY=<your key> bash long-request.sh
set -euo pipefail
url="${TABGATE_URL:-http://127.0.0.1:47652}"
auth="Authorization: Bearer ${TABGATE_KEY:?Set TABGATE_KEY to the key of your program}"
field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }

# A random UUID. Make it once and keep it: the same id never does the work twice.
hex=$(openssl rand -hex 16)
id="${hex:0:8}-${hex:8:4}-4${hex:13:3}-8${hex:17:3}-${hex:20:12}"

curl --silent --show-error --fail-with-body "$url/v1/images/generations" \
  -H "$auth" -H "Content-Type: application/json" \
  -H "Prefer: respond-async" -H "X-Tabgate-Request-Id: $id" \
  -d '{"model":"flow-image","prompt":"A lighthouse in fog"}'
echo

# Asking again is always safe. Sending the picture request again is not.
status=working
while [ "$status" = working ] || [ "$status" = waiting ]; do
  sleep 1
  view=$(curl --silent --show-error --fail-with-body "$url/tabgate/v1/requests/$id" -H "$auth")
  status=$(field status <<<"$view")
  echo "$status: $(field step <<<"$view")"
done
[ "$status" = done ] || {
  echo "$view" >&2
  exit 1
}

curl --silent --show-error --fail-with-body "$url/tabgate/v1/requests/$id/result" \
  -H "$auth" -o long-picture.json
sed -n 's/.*"b64_json":"\([^"]*\)".*/\1/p' long-picture.json | base64 -d >long-picture.png
echo "Saved long-picture.png"
```
