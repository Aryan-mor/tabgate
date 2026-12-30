# Changelog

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
