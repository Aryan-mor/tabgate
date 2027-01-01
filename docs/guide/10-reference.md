# Reference

The base address is `http://127.0.0.1:47652`. "Key" means `Authorization: Bearer <your key>`. Every
request needs a `Host` of `127.0.0.1:<port>` or `localhost:<port>` and no `Origin`. Without a key,
every address except the four open ones answers `401`. Field names are in snake_case. Errors are in
[Errors and limits](08-errors-and-limits.md). The control page on port 47653 has its own private
interface that programs do not use.

## Open routes

### `GET /tabgate/v1/hello`

No body. `200`:

```json
{
  "object": "tabgate.hello",
  "name": "tabgate",
  "version": "<version>",
  "api_version": 1,
  "chrome": "connected",
  "capabilities": [
    "accounts",
    "async_requests",
    "cancel",
    "chat_target",
    "connect",
    "projects",
    "requests",
    "warnings",
    "videos"
  ]
}
```

`chrome` is `unpaired`, `offline`, `connected` or `unavailable`.

### `POST /tabgate/v1/connect`

Body: `{"name":"My program","challenge":"<sha256 hex of your verifier>"}`.
`201`: `{"code":"K7QM","expires_at":1798617720,"id":"<uuid>"}`.
Errors: `connect_busy`, `invalid_request`.

### `POST /tabgate/v1/connect/{id}/redeem`

Body: `{"verifier":"<your verifier>"}`.
`202`: `{"status":"waiting"}`. `200`, once: `{"app_id":"…","key":"<your key>","permissions":[]}`.
Errors: `not_found`, `forbidden`, `connect_denied`, `connect_expired`.

### `POST /tabgate/v1/prove`

Body: `{"app_id":"…","nonce":"<64 hex>"}` (`app_id` is `setup` for the key shown by tabgate).
`200`: `{"proof":"<HMAC-SHA256(key, \"tabgate-server\\n\" + nonce), hex>"}`.
Errors: `app_not_found`, `invalid_request`.

## Models and chat (key)

### `GET /v1/models`

`200`: `{"object":"list","data":[{"id":"gemini-web","object":"model","created":0,"owned_by":"gemini"},{"id":"flow-image","object":"model","created":0,"owned_by":"flow"},{"id":"flow-video","object":"model","created":0,"owned_by":"flow"}]}`.

### `POST /v1/chat/completions`

Body: `{"model":"gemini-web","messages":[{"role":"user","content":"…"}],"stream":false}`. `content`
is text or text parts.
Headers: `X-Tabgate-Request-Id`, `Prefer`, `X-Tabgate-Chat`, `X-Tabgate-Accounts`.
`200`: `{"id":"chatcmpl-…","object":"chat.completion","created":…,"model":"gemini-web","choices":[{"index":0,"message":{"role":"assistant","content":"…","refusal":null},"finish_reason":"stop","logprobs":null}]}`.
With `stream`: `chat.completion.chunk` events, then `data: [DONE]`. `202` with `Prefer: respond-async`.

### `POST /v1/responses`

Body: `{"model":"gemini-web","input":"…","instructions":null,"previous_response_id":null,"conversation":null,"stream":false}`.
`input` is text, or messages (and `item_reference` items). Same headers.
`200`: a `response` object with `id` `resp_…`, `status` `completed`, `conversation.id` and one
`message` with `output_text`. With `stream`: the events from `response.created` to
`response.completed`.

### `POST /v1/conversations`

Body: `{}` or `{"metadata":{"gemini_chat":"/app/abc"}}`.
`200`: `{"id":"conv_…","object":"conversation","created_at":…,"metadata":{}}`.

### `GET /v1/conversations/{id}`

`200`: the same object, with `metadata.gemini_chat` once a chat is known. Error:
`conversation_not_found`.

## Pictures (key)

### `POST /v1/images/generations`

Body: `{"prompt":"…","model":"flow-image","size":"1024x1536","quality":"auto","n":1}`; only `prompt` is
required.
Headers: `X-Tabgate-Request-Id`, `Prefer`, `X-Tabgate-Project`, `X-Tabgate-Accounts`.
`200`: `{"created":…,"data":[{"b64_json":"…"}],"output_format":"png","size":"768x1376"}`.
Errors include `site_warning` and `accounts_used_up`
([accounts](07-optional-features.md#accounts)).

### `POST /v1/images/edits`

A form (`prompt`, `image` or `image[]`, optional `references` JSON metadata array, and the fields
above) or JSON with `images: [{"image_url":"data:…;base64,…","minor":false,"kind":"person","description":"…"}]`.
`minor`, `kind` (`person`, `place`, `object`) and `description` (up to 500 characters) are optional.
When `minor` is `true`, `image_url` (or the form file) may be omitted and Flow never receives that
picture. Headers and answer as for generations. On a minors refusal, tabgate retries once with all
person/unclassified references in words (keeping `place` and `object`), or returns
`flow_minors_refusal`.

## Videos (key)

[Videos](11-videos.md) explains the credits and the errors.

### `POST /v1/videos/generations`

A form (`prompt`, `image` for the start frame, optional `end_image`, `allow_credits=true`) or JSON
`{"prompt":"…","image_url":"data:…;base64,…","end_image_url":"data:…;base64,…","allow_credits":true}`.
`model` (`flow-video`), `n` (`1`), `aspect_ratio` (`9:16`) and `seconds` (`8`) are optional and take
only these values.
Headers: `X-Tabgate-Request-Id` (required), `Prefer`, `X-Tabgate-Project`, `X-Tabgate-Accounts`.
`200`: `{"created":…,"credits":10,"data":[{"path":"…/<id>.mp4","media_type":"video/mp4","bytes":…}]}`.
`path` is a file on this computer. Errors: `credits_not_allowed`, `video_limit`, `flow_policy`,
`flow_quota`, `flow_failed`, `flow_timeout`, `page_failed`, `site_warning`, `accounts_used_up`.

### `GET /tabgate/v1/videos/{id}`

The video of a request id of your program, also after a restart of tabgate. `200`:
`{"object":"tabgate.video","id":"…","status":"done","path":"…","media_type":"video/mp4","bytes":…,"credits":10,"error":null}`.
`status` is `done`, `failed` (with the `error` of Flow) or `sent` (it may be in Flow, and there is no
file here). `404 not_found` means that nothing was sent with this id.

## Projects (key)

### `PUT /tabgate/v1/projects/{name}`

Body: `{"flow_project":"/project/abc123"}`, or `{}` or `null` to keep what is known.
`200`: `{"object":"tabgate.project","name":"…","flow_project":"/project/abc123"}`; `flow_project` is
`null` until Flow made one.

### `GET /tabgate/v1/projects/{name}`

`200`: the same object. Error: `not_found`.

## Requests (key)

Only the requests of your program that have an id. All answer `request_not_found` for others.

### `GET /tabgate/v1/requests/{id}`

Query: `after` (revision), `wait` (seconds, at most 25). `200`: a `tabgate.request` object
([long requests](06-long-requests.md)).

### `GET /tabgate/v1/requests/{id}/result`

The status and body of the ordinary request; a chat result also carries `X-Tabgate-Chat`. Error:
`request_not_finished`.

### `DELETE /tabgate/v1/requests/{id}`

Cancels. `200`: the request object.

### `POST /tabgate/v1/requests/{id}/cancel`

The same as `DELETE`.

### `POST /tabgate/v1/requests/{id}/manual-answer`

Body: `{"answer":"…"}`. Completes a waiting or working chat request with the answer text the
person pasted, stops the Chrome job, and saves the answer in the conversation history.
`200`: the request object with `status: "done"`. Fetch the formatted reply from `/result`.
Errors: `invalid_request` (empty answer or picture request), `request_already_finished`,
`request_not_found`.

## Connection (key)

### `GET /tabgate/v1/status`

`200`:

```json
{
  "object": "tabgate.status",
  "app": { "id": "9f2c4b7a10d3e856", "name": "My program", "permissions": [] },
  "chrome": "connected",
  "capabilities": [
    "accounts",
    "async_requests",
    "cancel",
    "chat_target",
    "connect",
    "projects",
    "requests",
    "warnings",
    "videos"
  ],
  "models": { "chat": "gemini-web", "picture": "flow-image", "video": "flow-video" },
  "videos": { "max_per_run": 10, "used": 0 },
  "limits": { "chat_prompt": 31000, "file_bytes": 31457280, "prompt": 10000, "references": 5 },
  "line": { "running": 1, "waiting": 2 },
  "accounts": [],
  "used_up_accounts": [{ "account": "a@example.com", "message": "…", "until": 1798890000 }],
  "warnings": [{ "id": "…", "site": "flow", "message": "Unusual activity" }]
}
```

`app.id` is `setup` for the key shown by tabgate. An empty `accounts` means any account.
`used_up_accounts` are left alone until `until` (seconds since 1970) after their
[usage limit](07-optional-features.md#the-usage-limit-of-an-account).

### `DELETE /tabgate/v1/connection`

Removes your program; its key stops working and its requests are stopped. `200`:
`{"object":"tabgate.connection","deleted":true}`. Error: `permission_missing` for the `setup` key.
