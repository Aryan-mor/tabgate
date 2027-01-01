# Optional features

Plain OpenAI requests work without any of these. Check `capabilities` of `hello` or `status` before
you use one.

## Status

`GET /tabgate/v1/status` gives the connection, the state of Chrome, the models, the limits, how many
requests run and wait, the allowed accounts, those that reached their usage limit and the warnings.

## Named projects

By default all pictures of the API go into one Flow project. `X-Tabgate-Project: <name>` (1 to 100 of
`A-Z a-z 0-9 _ . -`) uses a project of its own, made by Flow with the first picture.
`PUT /tabgate/v1/projects/{name}` with `{"flow_project":"/project/abc123"}` sets it, and `GET` reads
it. Names belong to your program. If Flow opened another project than asked, the new one is kept,
also when the picture then failed. A Flow project belongs to one Google account, so with a list of
accounts tabgate keeps one per account for each name, and `GET` gives the one used last.

## Accounts

The person can list the Google accounts tabgate may use (empty: any signed-in account). The header
`X-Tabgate-Accounts: a@example.com, b@example.com` (1 to 5, in this order) only **narrows** it. No
overlap gives `403 account_not_allowed`, and nothing is sent.

With a list of the person, a picture or a video runs with its first account, and tabgate switches its
Flow tab to it. It goes to the next one when the account does not open, or when it reached its usage
limit.

### The usage limit of an account

Flow can say that an account reached its usage limit and that you **have not been charged**. Then,
and only with a list of the person:

- tabgate leaves that account alone for **24 hours** and makes the picture or video with the next one.
  Flow does not say when its limit resets, so 24 hours is a guess. A try that is too early is charged
  nothing, and tabgate then waits again.
- When every account is used up, requests get `403 accounts_used_up` with the time of each, and
  nothing is sent.
- The control page, `tabgate status`, `tabgate accounts` and `used_up_accounts` of `status` show
  them, with what Flow said. A restart keeps them.

tabgate stops all work in Flow instead (a warning, below) when the text does not say that nothing was
charged, when another picture or video may be in the making, or when the person has no list.

After the person was asked to press, a second picture or video may have been started. The account is
then left alone as above, but this request fails (`page_failed`, for a video `flow_quota`) and is not
made with another account. Look in Flow before you ask again.

**Google can see the change to another account after a limit as a way around the limit, and may
restrict the accounts.** List more than one account only if you accept that.

## Warnings

When Google warns about limits or unusual activity (other than the usage limit above), tabgate stops all work on that site until **a
person** looked at it and clicked **Unlock** on tabgate's control page. No key, permission, API
route or command can do that. Further requests for the site get `403 site_warning`, and waiting ones
are refused.

A connected program should show the warning to its user, with a button or link that opens tabgate's
control page:

- Read `warnings` from `status`: `[{ "id", "site": "flow" | "gemini", "message" }]`.
- Show the message and "Look at the site in Chrome, then click Unlock on tabgate's page."
- Let the button open `tabgate://open` (installed tabgate). For a source copy, tell the person to run
  `tabgate open`. `http://127.0.0.1:47653` alone does not work as a link.
- Do not retry. Ask `status` again until the warning is gone.

## Stop

The person can stop the running request on the control page. Your program stops its own with
[cancel](06-long-requests.md).

## Example

<!-- example: typescript/optional-features.ts -->

```ts
/** Warnings, a project and accounts: `TABGATE_KEY=<your key> node optional-features.ts`. */
import { z } from "zod";

const ADDRESS = process.env.TABGATE_URL ?? "http://127.0.0.1:47652";
const key = process.env.TABGATE_KEY;
if (!key) {
  throw new Error("Set TABGATE_KEY to the key of your program.");
}
const authorization = { Authorization: `Bearer ${key}` };

const statusSchema = z.object({
  accounts: z.array(z.string()),
  capabilities: z.array(z.string()),
  warnings: z.array(z.object({ message: z.string(), site: z.enum(["flow", "gemini"]) })),
});

const response = await fetch(`${ADDRESS}/tabgate/v1/status`, { headers: authorization });
if (!response.ok) {
  throw new Error(await response.text());
}
const { accounts, capabilities, warnings } = statusSchema.parse(await response.json());

// Only a person can lift a warning. Show it, with a button that opens tabgate's page.
for (const { message, site } of warnings) {
  console.info(`${site} warned: ${message}`);
  console.info("Look at the site, then click Unlock on tabgate's page: tabgate://open");
}

if (capabilities.includes("projects")) {
  const project = await fetch(`${ADDRESS}/tabgate/v1/projects/example-story-1`, {
    headers: authorization,
    method: "PUT",
  });
  console.info(await project.text());
}

// The person's list wins. A program can only narrow it.
console.info(`Allowed accounts: ${accounts.join(", ") || "any signed-in account"}`);

if (!warnings.some(({ site }) => site === "flow")) {
  const account = process.env.TABGATE_ACCOUNT;
  const picture = await fetch(`${ADDRESS}/v1/images/generations`, {
    body: JSON.stringify({ prompt: "A paper boat" }),
    headers: {
      ...authorization,
      "X-Tabgate-Project": "example-story-1",
      ...(account && { "X-Tabgate-Accounts": account }),
    },
    method: "POST",
  });
  if (!picture.ok) {
    throw new Error(await picture.text());
  }
  console.info("The picture is in the Flow project of example-story-1.");
}
```
