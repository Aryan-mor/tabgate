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
