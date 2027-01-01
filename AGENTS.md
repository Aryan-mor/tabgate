# AGENTS.md

tabgate is a local program that serves an OpenAI-style API for Google Gemini and Flow. A Chrome
extension does the work in the person's own tabs. Other programs, such as StoryPilot, connect to it
over HTTP. Google may restrict an account that uses automation.

| Folder                    | What it is                                                 |
| ------------------------- | ---------------------------------------------------------- |
| `apps/bridge`             | tabgate: program, CLI, control server, install, updates    |
| `apps/bridge/test-server` | The real API with a pretended extension, for tries         |
| `apps/control`            | The control page                                           |
| `apps/extension`          | The Chrome extension                                       |
| `packages/bridge`         | Extension link, jobs and the API, for any host             |
| `packages/control-api`    | Schemas shared by the control page, the CLI and the server |
| `packages/protocol`       | Messages between extension and program, and the limits     |
| `packaging/windows`       | Portable folder and installer                              |
| `docs/guide`              | The guide for people and program authors                   |
| `docs/examples`           | Tested examples and the checks of the guide                |

## Commands and checks

pnpm + TypeScript (strict, ESM) + ESLint + Prettier. Use pnpm, never npm or yarn.

`pnpm format:check`, `pnpm lint` (0 warnings), `pnpm check-types`, `pnpm test` and `pnpm build` pass
before you finish. Never fix a failure by weakening a lint rule or a tsconfig option.

`node apps/bridge/test-server/start.ts` starts the test server. It prints `url` and `key` and takes
`allow`, `deny`, `warn flow`, `warn gemini`, `offline` and `quit` on stdin.

## Code

- Group code by feature. One file, one job; small functions with early returns; named exports.
- No `any`. Parse with Zod where data comes in: the API, the socket, files and typed commands.
- Relative imports have no `.js` suffix, because Vite resolves them.
- Comments: none by default, at most two lines that explain why. JSDoc for exports.
- Conventional Commits.

## Working on tabgate

Ports on `127.0.0.1`: 47650 extension, 47652 API, 47653 control page.

Never weaken these:

- The API refuses every `Origin`, a foreign `Host` and a cross-site `Sec-Fetch-Site`, and sends no
  CORS header. A key is checked before the address is looked at.
- **A warning of Flow or Gemini is lifted only by a person's click on tabgate's control page.** No app
  key, permission, API route, MCP tool or command may lift it. `unlock` only opens the page.
- A request that may have reached Google is never sent again by itself.
- A video costs credits: it is sent only with `allow_credits`, within the limit per run that only the
  person sets, and Flow's button is pressed at most once for it.
- The only exception to the three rules above: Flow says that an account reached its **usage limit**
  and that nothing was charged, and the person listed their accounts. Nothing is locked then. The
  account is left alone for 24 hours and the same request runs on the next one, so a video's button
  is pressed once per account. A request is not moved after the person was asked to press. Without
  that text, without a list, or when something else may still be made, it stays a warning.
- A key comes only to the holder of the verifier, after a person's click, once. No key in a URL, a
  log or `hello`.
- The control page needs a one-time ticket and a session token, no cookies.
- `tabgate://` only opens or starts the program.

Also:

- One job runs in Chrome at a time.
- `src/flow-page.ts` and `src/gemini-page.ts` of the extension are each built as one plain file,
  because Chrome runs them inside the page. Everything they look for is in `page/selectors.ts`.
- The extension asks only for permissions that it uses, and registers Chrome listeners at the top
  level of `background.ts`.
- In `packages`, "the app" means the host program. Keep the packages free of one host's names.
- Tests never use real Google pages, the live Chrome, the usual ports, the real data folder, keychain
  or registry. Use port 0, temporary folders, memory stores and injected runners.

## Connecting a program to tabgate

1. `GET http://127.0.0.1:47652/tabgate/v1/hello`.
2. `POST /tabgate/v1/connect` with `{name, challenge}`, show the code, then `redeem` with the verifier
   until the person allows.
3. `POST /tabgate/v1/prove`, then use the key with `/v1` as an OpenAI service: `gemini-web`,
   `flow-image` and `flow-video`, no retries, long timeout.
4. Without connecting: the person copies address and key from the control page.

Details: [connect](docs/guide/02-connect-an-app.md), [requests](docs/guide/06-long-requests.md),
[warnings](docs/guide/07-optional-features.md), [reference](docs/guide/10-reference.md).

## How to add an endpoint

1. A Zod schema for what comes in, in the folder of its feature.
2. The route, listed through `packages/bridge/src/api/routes.ts`.
3. A new error code goes into `api-error.ts`; it is repeatable only when nothing was sent.
4. A test with `startFakeExtension`.
5. `docs/guide/10-reference.md`, `08-errors-and-limits.md` and, when useful, an example in
   `docs/examples` with its copy in the guide. Tests compare them with the code.

## Privacy

No account names, ids, emails or keys in the repository. Examples use placeholders such as
`<your key>` and `a@example.com`.
