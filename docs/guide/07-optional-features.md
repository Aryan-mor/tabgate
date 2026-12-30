# Optional features

Plain OpenAI requests work without any of these. Check `capabilities` of `hello` or `status` before
you use one.

## Status

`GET /tabgate/v1/status` gives the connection, the state of Chrome, the models, the limits, how many
requests run and wait, the allowed accounts and the warnings.

## Named projects

By default all pictures of the API go into one Flow project. `X-Tabgate-Project: <name>` (1 to 100 of
`A-Z a-z 0-9 _ . -`) uses a project of its own, made by Flow with the first picture.
`PUT /tabgate/v1/projects/{name}` with `{"flow_project":"/project/abc123"}` sets it, and `GET` reads
it. Names belong to your program. If Flow opened another project than asked, the new one is kept,
also when the picture then failed.

## Accounts

The person can list the Google accounts tabgate may use (empty: any signed-in account). The header
`X-Tabgate-Accounts: a@example.com, b@example.com` (1 to 5, in this order) only **narrows** it. No
overlap gives `403 account_not_allowed`, and nothing is sent.

## Warnings

When Google warns about limits or unusual activity, tabgate stops all work on that site until **a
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
