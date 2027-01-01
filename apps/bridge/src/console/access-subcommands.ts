import {
  clearRecipesAnswerSchema,
  maxVideosSchema,
  pairAnswerSchema,
  setupAnswerSchema,
} from "@packages/control-api/requests";
import type { ControlView } from "@packages/control-api/view";
import { NOT_RUNNING } from "./control-client";
import { describeRecipes, NO_WARNING, UNLOCK_ON_PAGE } from "./describe";
import { describeApps, describeUsedUp, describeVideos } from "./describe-view";
import { requireTerminal, type Subcommand, type SubcommandContext } from "./subcommand";

const view = async ({ client }: SubcommandContext): Promise<ControlView> => {
  const read = await client.read();
  if (!read) {
    throw new Error(NOT_RUNNING);
  }
  return read;
};

const apps: Subcommand = async (context, [action, id]) => {
  if ((action === "remove" || action === "revoke") && id) {
    await context.client.send("DELETE", `/control/apps/${encodeURIComponent(id)}`);
    context.write("Removed. Its key no longer works.");
    return 0;
  }
  if (action !== undefined && action !== "list") {
    context.write("Type: tabgate apps, or tabgate apps remove <id>.");
    return 1;
  }
  for (const line of describeApps((await view(context)).apps)) {
    context.write(line);
  }
  return 0;
};

const answer =
  (action: "allow" | "deny"): Subcommand =>
  async (context, [code]) => {
    if (action === "allow") {
      requireTerminal(context);
    }
    if (!code) {
      context.write(`Type: tabgate ${action} <code>.`);
      return 1;
    }
    await context.client.send("POST", `/control/connect/${action}`, { code });
    context.write(action === "allow" ? "Allowed." : "Denied.");
    return 0;
  };

const pair: Subcommand = async ({ client, write }) => {
  const { code } = pairAnswerSchema.parse(await client.send("POST", "/control/pair"));
  write(`Pairing code: ${code}. Enter it in the popup of the extension within 5 minutes.`);
  return 0;
};

const unpair: Subcommand = async ({ client, write }) => {
  await client.send("POST", "/control/unpair");
  write("The extension is forgotten.");
  return 0;
};

const accounts: Subcommand = async (context, args) => {
  if (args.length > 0) {
    const list = args[0] === "all" ? [] : args;
    await context.client.send("PUT", "/control/accounts", { accounts: list });
  }
  const read = await view(context);
  const saved = read.accounts.join(", ");
  context.write(
    read.accountsProblem ?? (saved ? `Accounts: ${saved}` : "Every signed-in account is allowed."),
  );
  for (const line of describeUsedUp(read.usedUpAccounts)) {
    context.write(line);
  }
  return 0;
};

const unlock: Subcommand = async (context, [site]) => {
  if (site !== "flow" && site !== "gemini") {
    context.write("Type: tabgate unlock flow, or tabgate unlock gemini.");
    return 1;
  }
  if (!(await view(context)).warnings.some((warning) => warning.site === site)) {
    context.write(NO_WARNING);
    return 0;
  }
  context.write(UNLOCK_ON_PAGE);
  await context.client.send("POST", `/control/warnings/${site}/show`);
  return 0;
};

const key: Subcommand = async (context, [action]) => {
  if (action === "new") {
    await context.client.send("POST", "/control/key");
    context.write('The key is new. Type "tabgate key" to give it to your program.');
    return 0;
  }
  requireTerminal(context);
  const { text } = setupAnswerSchema.parse(await context.client.send("GET", "/control/setup"));
  context.write(text);
  return 0;
};

const recipes: Subcommand = async (context, [action]) => {
  if (action === "clear") {
    const { cleared } = clearRecipesAnswerSchema.parse(
      await context.client.send("DELETE", "/control/recipes"),
    );
    context.write(
      cleared === 0 ? "No learned clicks to clear." : `Cleared ${cleared} learned clicks.`,
    );
    return 0;
  }
  if (action !== undefined) {
    context.write("Type: tabgate recipes, or tabgate recipes clear.");
    return 1;
  }
  context.write(describeRecipes((await view(context)).learnedRecipes));
  return 0;
};

const videos: Subcommand = async (context, [action, count]) => {
  if (action !== undefined) {
    const maxPerRun = maxVideosSchema.safeParse(count === undefined ? undefined : Number(count));
    if (action !== "limit" || !maxPerRun.success) {
      context.write("Type: tabgate videos, or tabgate videos limit <0 to 100>.");
      return 1;
    }
    // Every video costs credits of Flow, so a script cannot raise the limit.
    requireTerminal(context);
    await context.client.send("PUT", "/control/videos", { maxPerRun: maxPerRun.data });
  }
  context.write(describeVideos((await view(context)).videos));
  return 0;
};

/** Who may use tabgate: connected programs, the extension, accounts, warnings and the key. */
export const ACCESS_SUBCOMMANDS: Readonly<Record<string, Subcommand>> = {
  accounts,
  allow: answer("allow"),
  apps,
  deny: answer("deny"),
  key,
  pair,
  recipes,
  unlock,
  unpair,
  videos,
};
