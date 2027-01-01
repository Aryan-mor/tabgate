# tabgate

Use Google Gemini and Flow from your own programs, the way you use the OpenAI API. A small program on
your computer serves the API, and a Chrome extension does the work by hand in your own Gemini and
Flow tabs.

**Read this first.** tabgate works in your own Google account, without an API key from Google. The
extension presses a button that Flow wants a person to press (through `chrome.debugger`), and Google
may restrict an account that uses automation. The pages can change at any time, and then tabgate fails
until it is updated. It is not affiliated with Google.

**Status:** early. It is tested with stand-ins for Gemini and Flow, and was not yet tried as a whole on
the real pages. It was only run on Windows.

## Start

You need Node 24 or later, pnpm, Chrome signed in to Gemini and Flow with both pages in English, and a
safe place for secrets (Windows Credential Manager, macOS Keychain or a Linux secret service).

```sh
pnpm install
pnpm build
node apps/bridge/dist/tabgate.js
```

1. In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick
   `apps/extension/dist`.
2. Type `pair` into tabgate and enter the code in the popup of the extension.
3. Type `setup` to see the address, the key and a Python example.

**The guide** starts at [docs/guide/01-install.md](docs/guide/01-install.md). It covers
[connecting your program](docs/guide/02-connect-an-app.md) with one click,
[first requests](docs/guide/03-first-request.md) and the [reference](docs/guide/10-reference.md). The
commands of the program are also in [apps/bridge/README.md](apps/bridge/README.md).

## The API

The address is `http://127.0.0.1:47652/v1`, and each request needs the key from `setup`. The models
are `gemini-web`, `flow-image` and [`flow-video`](docs/guide/11-videos.md).

| Request                       | What happens                                                        |
| ----------------------------- | ------------------------------------------------------------------- |
| `GET /v1/models`              | Lists the two models                                                |
| `POST /v1/chat/completions`   | Sends a message to Gemini, and continues a chat that it knows       |
| `POST /v1/responses`          | The same, with `previous_response_id` or `conversation`             |
| `POST /v1/conversations`      | Makes a conversation, or takes over a chat (`metadata.gemini_chat`) |
| `GET /v1/conversations/{id}`  | Returns it, with the address of the chat                            |
| `POST /v1/images/generations` | Makes a picture in Flow                                             |
| `POST /v1/images/edits`       | The same with one to five reference pictures                        |
| `POST /v1/videos/generations` | Makes a video in Flow from a start and an end frame. Costs credits  |

- **Ask for one code block.** The answer is the longest code block of what Gemini wrote. An answer
  without one is an error.
- **One request runs at a time.** A picture can take minutes. Give your program a timeout of 30 minutes
  and no repeats.
- **Streaming** works for chat. The text comes in one piece at the end.
- **Pictures:** `size` becomes the nearest of 9:16, 16:9 and 1:1, and the result is always `b64_json`.
  References can carry optional `minor`, `kind` (`person`, `place`, `object`) and `description`
  fields; references marked `minor: true` are never uploaded to Flow and are described in words
  instead. On a Flow minors refusal, tabgate retries once with all person references turned into
  words, or fails with `flow_minors_refusal`.
- **Refused:** tools, `n` above 1, JSON schemas, pictures or files inside a chat message, masks and
  web addresses of input pictures. Settings that the pages do not have, such as `temperature`, are
  ignored.
- **Warnings:** when Google warns about limits or unusual activity, all work on that site stops until
  you look at the site and click **Unlock** on tabgate's control page. No key, program or command can
  do that.
- **Learned clicks:** when fixed selectors miss Flow Generate, Flow Retry, or Gemini Send, tabgate
  tries a previously learned element description (matched by role, label, short text, tag, stable
  data attributes, landmarks, and position relative to the prompt box). If that fails, it asks you to
  press the control and remembers the clicked element only when the expected action follows. No
  page or prompt text is stored, and a recipe is dropped after 3 consecutive failures. Check the count
  with `tabgate status` or `tabgate recipes`, and clear them with `tabgate recipes clear`.

It listens only on your computer and refuses requests of websites.

## What is here

| Folder                 | What it is                                                   |
| ---------------------- | ------------------------------------------------------------ |
| `apps/bridge`          | tabgate, the program                                         |
| `apps/control`         | Its control page                                             |
| `apps/extension`       | The Chrome extension                                         |
| `packages/bridge`      | The connection to the extension, the jobs and the API        |
| `packages/control-api` | What the control page, the commands and the program exchange |
| `packages/protocol`    | The messages between the extension and the program           |
| `packaging/windows`    | The portable folder and the installer                        |
| `docs`                 | The guide and its tested examples                            |

tabgate is a program of its own. Other programs, such as StoryPilot, connect to it over HTTP. An
older StoryPilot with its own extension uses port 47650 too, so run only one of the two and turn on
only one of the two extensions.

## License

[MIT](LICENSE). The popup uses components of [shadcn/ui](apps/extension/LICENSE-shadcn) that came through
[shadcn-admin](apps/extension/LICENSE-shadcn-admin), under their own MIT notices.
