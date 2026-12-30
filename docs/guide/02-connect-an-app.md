# Connect a program

A program needs an address and a key. The easy way takes one click of the person: the program asks,
the person clicks **Allow** on tabgate's own page, and the program receives its own key.

1. `GET /tabgate/v1/hello` to find tabgate. No key.
2. `POST /tabgate/v1/connect` with your name and a challenge. tabgate opens its page.
3. Show the person the code you got back.
4. `POST /tabgate/v1/connect/{id}/redeem` until the person answered. You get the key once.
5. `POST /tabgate/v1/prove` to check the server, then use the key.

## 1. Discovery

Ask only `http://127.0.0.1:47652/tabgate/v1/hello`, with a short timeout (1.5 seconds) and without
following redirects.

| What happens                          | What it means                             | Tell the person           |
| ------------------------------------- | ----------------------------------------- | ------------------------- |
| No answer                             | Not installed, or not running             | Install it, or start it   |
| An answer that is not `tabgate.hello` | Another program uses the port             | Close that program        |
| `api_version` below what you need     | tabgate is too old                        | Update tabgate            |
| `chrome` is `unpaired`                | No extension yet                          | Pair it on tabgate's page |
| `chrome` is `offline`                 | Chrome is closed, or the extension is off | Open Chrome               |
| `chrome` is `unavailable`             | tabgate cannot serve the extension        | Look at tabgate's page    |
| `chrome` is `connected`               | Ready                                     |                           |

An installed tabgate can be started by opening `tabgate://start`, and `tabgate://open` also opens
its page. A source copy does not register these.

## 2 to 4. Ask and collect the key

Make 32 random bytes (as text, for example 64 hex characters): the **verifier**. Keep it to yourself
and send its SHA-256 as hex, the **challenge**:

```json
{ "name": "My program", "challenge": "<sha256 of the verifier, hex>" }
```

The name is one line of 1 to 40 characters and is shown as "A program that calls itself …". The
answer is `201` with `{ "id": "…", "code": "K7QM", "expires_at": 1798617720 }`. **Show the code.**

On tabgate's page the person sees your name, the same code, **Deny** and **Allow** (Allow becomes
active after a second). They can also run `tabgate allow K7QM`.

Now repeat `redeem` with `{ "verifier": "…" }`, about once a second:

- `202 {"status":"waiting"}`: not answered yet.
- `200 {"key":"…","app_id":"…","permissions":[]}`: allowed. **The key comes only once.**
- `403 connect_denied`: the person said no. `410 connect_expired`: after 2 minutes.

Only one request can be open (`409 connect_busy`). After 3 denied or expired requests within
10 minutes, tabgate refuses new ones until the person opens the control page themselves
(`tabgate open` or the Start menu; `tabgate://open` does not count).

There are no permissions: send no `permissions` field. No key can lift a Google warning.

## 5. Check the server before you send the key

Before the first call with a key, after your start or after a lost connection:

```json
{ "app_id": "…", "nonce": "<64 random hex characters>" }
```

`POST /tabgate/v1/prove` answers `{"proof":"…"}`, which must equal
`HMAC-SHA256(key, "tabgate-server\n" + nonce)` in hex, with the key as text. A wrong proof means
another program took the port: do not send the key. `404 app_not_found` means the person removed the
connection: forget the key and connect again.

## Complete examples

<!-- example: typescript/connect.ts -->

```ts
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
```

<!-- example: python/connect.py -->

```py
"""Gets a key that the person allows with one click on tabgate's page. Only the standard library."""

import hashlib
import hmac
import json
import os
import secrets
import time
import urllib.error
import urllib.request

ADDRESS = os.environ.get("TABGATE_URL", "http://127.0.0.1:47652")
# No proxy: the address is on this computer.
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def call(path, body=None, key=None):
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(ADDRESS + path, data=data, headers=headers)
    try:
        with OPENER.open(request, timeout=30) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        problem = json.load(error)["error"]
        raise SystemExit(f"{problem['code']}: {problem['message']}")


# Is tabgate there? No key is needed, and none is sent.
_, hello = call("/tabgate/v1/hello")
assert hello["object"] == "tabgate.hello"

# Ask. Only the holder of the verifier can collect the key.
verifier = secrets.token_hex(32)
challenge = hashlib.sha256(verifier.encode()).hexdigest()
_, opened = call("/tabgate/v1/connect", {"name": "Python example", "challenge": challenge})
print(f"Code {opened['code']}. Click Allow on the tabgate page that opened.", flush=True)

status = 202
while status == 202:
    time.sleep(1)
    status, connected = call(f"/tabgate/v1/connect/{opened['id']}/redeem", {"verifier": verifier})
key, app_id = connected["key"], connected["app_id"]

# Check that the server knows the key, before the key is ever sent to it.
nonce = secrets.token_hex(32)
_, proved = call("/tabgate/v1/prove", {"app_id": app_id, "nonce": nonce})
expected = hmac.new(key.encode(), f"tabgate-server\n{nonce}".encode(), hashlib.sha256)
if not hmac.compare_digest(proved["proof"], expected.hexdigest()):
    raise SystemExit("This is not your tabgate. The key was not sent.")

_, state = call("/tabgate/v1/status", key=key)
# Keep the key in the secret store of your system. Do not print or log it.
print(f"Connected as app {app_id}. Chrome: {state['chrome']}.")
```

<!-- example: curl/connect.sh -->

```sh
#!/usr/bin/env bash
# Gets a key that the person allows with one click on tabgate's page. Needs curl and openssl.
set -euo pipefail
url="${TABGATE_URL:-http://127.0.0.1:47652}"

call() {
  local answer
  answer=$(curl --silent --show-error --fail-with-body "$@") || {
    echo "$answer" >&2
    exit 1
  }
  printf '%s' "$answer"
}
field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }
sha256() { openssl dgst -sha256 "$@" | sed 's/.*[ =]//'; }

verifier=$(openssl rand -hex 32)
challenge=$(printf '%s' "$verifier" | sha256)
opened=$(call "$url/tabgate/v1/connect" -d "{\"name\":\"curl example\",\"challenge\":\"$challenge\"}")
id=$(field id <<<"$opened")
echo "Code $(field code <<<"$opened"). Click Allow on the tabgate page that opened."

key=""
while [ -z "$key" ]; do
  sleep 1
  answer=$(call "$url/tabgate/v1/connect/$id/redeem" -d "{\"verifier\":\"$verifier\"}")
  key=$(field key <<<"$answer")
done
app_id=$(field app_id <<<"$answer")

# Check that the server knows the key, before the key is ever sent to it.
nonce=$(openssl rand -hex 32)
proof=$(call "$url/tabgate/v1/prove" -d "{\"app_id\":\"$app_id\",\"nonce\":\"$nonce\"}" | field proof)
expected=$(printf 'tabgate-server\n%s' "$nonce" | sha256 -hmac "$key")
[ "$proof" = "$expected" ] || {
  echo "This is not your tabgate." >&2
  exit 1
}

# A file that only you can read. Better is the secret store of your system.
(umask 077 && printf '%s' "$key" >tabgate.key)
call "$url/tabgate/v1/status" -H "Authorization: Bearer $key" >/dev/null
echo "Connected as app $app_id. The key is in tabgate.key."
```

## Keep the key

- Keep it in the secret store of your system. Never put it in a URL, a log or your code.
- The person can disconnect you on the control page. You can remove yourself with
  `DELETE /tabgate/v1/connection`.

## Without connecting: address and key by hand

Any program that accepts an OpenAI-compatible service works with:

| Setting       | Value                       |
| ------------- | --------------------------- |
| Base URL      | `http://127.0.0.1:47652/v1` |
| API key       | `<your key>`                |
| Chat model    | `gemini-web`                |
| Picture model | `flow-image`                |

The person gets the address and key on the control page (**Settings**, **Show address and key**),
with `tabgate key` or by typing `setup` in a running tabgate. This key stands for the built-in
program `setup`. **Make a new key** locks out everything that used the old one; connected programs
keep their own keys.

In your own program, offer "Enter address and key" as a fallback next to the connect button, with
the address prefilled and optional model names.

## Security limits

- Websites cannot use tabgate: it refuses every request with an `Origin` header, a `Host` other than
  `127.0.0.1` or `localhost`, and `Sec-Fetch-Site` other than `none`. It never sends CORS headers.
- A program that runs as the same user can read that user's keychain and files. No local handshake
  stops that.
- During your very first connection, a program that already holds port 47652 could pose as tabgate.
  The `prove` step protects every later call, not the first one.
