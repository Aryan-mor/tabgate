# Changelog

## 0.6.0

Reload the extension in `chrome://extensions` after updating: an older extension does not report a
usage limit or an account that does not open.

### Added

- With a list of Google accounts, a picture or a video in Flow runs with the first one that is not
  used up, and tabgate switches its tab to it. When Flow says that an account reached its usage limit
  and that nothing was charged, that account is left alone for 24 hours and the job runs on the next.
  Google can see this as a way around the limit and may restrict the accounts. Without a list, and
  for every other warning, nothing changes: the site stays locked until you unlock it.
- The error `accounts_used_up` when every account is used up, `used_up_accounts` in the status, and
  the same on the control page and in `tabgate status` and `tabgate accounts`.

### Changed

- With a list of accounts, each one keeps its own Flow project.

## 0.5.1

### Fixed

- A Flow picture or video no longer depends on the tabgate tab being seen. In a covered or
  minimized window the tab drew nothing, so a video could fail at "the setting Video". tabgate now
  keeps it drawing for as long as the job runs, and Chrome shows its debugging bar for that long.

## 0.5.0

Reload the extension in `chrome://extensions` after updating: an older extension does not know the
new video orders.

### Added

- Videos in Flow: `POST /v1/videos/generations` (model `flow-video`) makes one 9:16, 8 second video
  with Veo 3.1 Lite from a start frame, an optional end frame and a prompt, saves the mp4 and returns
  its path. `GET /tabgate/v1/videos/{id}` finds it again after a restart.
- A guard for credits: every request needs `allow_credits`, one run makes at most 10 videos
  (`tabgate videos limit <n>`), the button is pressed at most once, and a request id is never sent
  twice.
- Errors with Flow's own words: `flow_policy`, `flow_quota`, `flow_failed` and `flow_timeout`, and
  `video_limit` and `credits_not_allowed`.

### Fixed

- A picture job switches Flow back to image mode first.

## 0.4.2

### Fixed

- Tolerant Gemini prompt verification (`verifyPastedText`) handles editor normalisations such as
  joined/split lines, blank lines, indents, CRLF, NBSP, zero-width characters, and dropped
  single-character lines while still checking the message marker, length ratio, and end of the
  message. Also reads `.value` for textarea editors and expands Gemini's prompt box selector for
  `rich-textarea` / `.ql-editor`.
- Robust Gemini Send button detection (`find-send.ts`) and fallback chain: `chrome.debugger` click
  on the best unobstructed send button in the active composer, then trusted `Ctrl+Enter`, then
  trusted `Enter`, then script click, then learned recipe, then waiting for the user's send while
  learning from the click. Verifies send started before trying the next strategy so messages are
  never sent twice, and logs which strategy worked.
- Manual escape hatch when prompt pasting/verification or automatic sending fails: tries
  `execCommand("insertText")` if paste leaves the box empty, copies the full message to the
  clipboard when needed, shows `"tabgate could not send this. Please check the text and press Send
yourself"`, and waits for the user's send before failing with the real reason.

### Added

- `POST /tabgate/v1/requests/{id}/manual-answer` so callers can submit Gemini's answer text manually
  for a waiting or working chat request, stopping the Chrome job and saving the answer in the
  conversation history. Adds the `request_already_finished` (`409`) error code.
- Extension auto-reload on bridge version upgrade: the bridge includes its version in the `ready`
  handshake message and the extension reloads itself once when a newer `major.minor.patch` bridge
  connects (guarded in persistent storage to avoid reload loops).

## 0.4.1

### Fixed

- Skip sending an empty `recipesSync` message on initial extension connection so older extension
  workers (`0.3.x`) remain connected until reloaded in `chrome://extensions`.

## 0.4.0

### Added

- Learned click fallback (no LLM) for Flow Generate, Flow Retry, and Gemini Send: when fixed
  selectors fail and no start was already seen, tabgate tries the best matching learned element
  description (role, aria-label, title, short label text, tag, type, stable data attributes,
  landmarks, and position relative to the active prompt editor) via `chrome.debugger` and verifies
  the expected effect.
- Capture-phase click learning while waiting for the user to press a control: records the element
  only when the expected effect follows within a short window, stores no page or prompt text beyond
  what identifies the element, and never records clicks outside those waiting moments.
- Bridge recipe store (`learned-recipes.json` in the data folder) synced with the extension over the
  existing WebSocket link, with success/failure counts and automatic removal after 3 consecutive
  failures.
- Learned click count shown in `tabgate status`, interactive `status`, and the control page Status
  section, plus `tabgate recipes [clear]` (and interactive `recipes [clear]`) and a clear button on
  the control page.

## 0.3.1

### Fixed

- Auto-press of Google Flow's Generate and Retry buttons now works in both the normal and expanded
  prompt editor states: ranks all enabled candidates (preferring visible buttons inside the active
  composer/overlay and unobstructed hit points, with safe fallback matching relative to the prompt
  editor), tries inner hit-test points within the viewport, retries with instant scrolling, focused
  trusted `Enter`, and verified `Ctrl+Enter` before falling back to manual press, never double-
  presses once a start is seen, and logs which strategy worked or why a strategy failed.

## 0.3.0

### Added

- Optional `minor`, `kind` (`person`, `place`, `object`) and `description` fields on
  `POST /v1/images/edits` references (JSON `images` items and multipart form `references`).
  References marked `minor: true` are never uploaded to Flow; their description and a framing line
  keeping the face away are placed in the prompt within Flow's 10,000-character limit.
- Detection of Google Flow minors refusals from error text (requiring a minors word and a picture
  word, ignoring phrases such as "a minor defect").
- One automatic retry with all `person` and unclassified references turned into words (keeping
  `place` and `object` references), skipping the retry when it would be identical.
- New error code `flow_minors_refusal` (HTTP `422`, not repeatable) with message
  `"Google Flow does not accept pictures of children. This picture needs another image system."`.

### Fixed

- Treat a missing GitHub release as no update instead of an error.

## 0.2.0

The first release of tabgate as a program of its own. Before, it ran inside StoryPilot.

### Added

- A program with its own command line (`start`, `stop`, `status`, `open` and more) and a control
  page on `127.0.0.1:47653`, opened with a one-time ticket.
- A Windows installer and a portable zip. The installer puts `tabgate` on your `PATH`, adds a Start
  menu entry and the address `tabgate://`.
- Autostart and updates from GitHub Releases, checked against `SHA256SUMS`.
- One-click connection for programs, with a key of their own that can be removed at any time.
  Removing it also stops the requests of that program.
- API routes under `/tabgate/v1/`: hello, connect, prove, status, projects and requests with
  progress, result and cancel.
- `X-Tabgate-*` headers for request ids, Flow projects, the Gemini chat and Google accounts.
- A guide in `docs/guide` with tested examples.

### Changed

- A warning of Flow or Gemini can be lifted only by a person's click on the control page. No key,
  program, API route or command can lift it. `unlock` only opens the page.
- Each program sees only its own conversations, projects and requests.
- The API also refuses a `Sec-Fetch-Site` header other than `none`.

### Moving from StoryPilot

- Close StoryPilot 0.1.13 or older, because it uses the same port for the extension.
- Pair the Chrome extension again.
- At its first start tabgate takes over the warnings that StoryPilot had saved. A site with a warning
  stays paused until you click **Unlock** on tabgate's control page.

### Known limits

- The installer is not code signed, so Windows may warn you.
- Installers exist only for Windows. macOS and Linux run from source.
- A program that runs as your Windows user can read what your user can read.
