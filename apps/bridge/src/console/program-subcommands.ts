import { RELEASES_URL } from "@packages/control-api/address";
import { parseSchemeUrl } from "../install/url-scheme";
import { describeView } from "./describe-view";
import { ensureRunning, stopRunning } from "./running";
import type { Subcommand, SubcommandContext } from "./subcommand";

const start: Subcommand = async (context) => {
  const { isStarted } = await ensureRunning(context);
  context.write(isStarted ? "tabgate started." : "tabgate already runs.");
  return 0;
};

const stop: Subcommand = async (context) => {
  context.write((await stopRunning(context)) ? "tabgate stopped." : "tabgate is not running.");
  return 0;
};

const status: Subcommand = async ({ client, version, write }, [format]) => {
  const view = await client.read();
  if (format === "--json") {
    write(JSON.stringify(view ? { state: "running", ...view } : { state: "stopped", version }));
  } else {
    write(view ? describeView(view).join("\n") : "tabgate is not running.");
  }
  return view ? 0 : 1;
};

const open: Subcommand = async (context) => {
  await ensureRunning(context);
  await context.client.send("POST", "/control/open");
  return 0;
};

/** An address of `tabgate://`, which any website can trigger. */
const url: Subcommand = async (context, [address = ""]) => {
  const action = parseSchemeUrl(address);
  if (!action) {
    return 1;
  }
  await ensureRunning(context);
  if (action === "open") {
    await context.client.send("POST", "/control/open-from-link");
  }
  return 0;
};

const autostart: Subcommand = async (context, [action = "status"]) => {
  if (action === "on") {
    await context.autostart.enable();
  } else if (action === "off") {
    await context.autostart.disable();
  } else if (action !== "status") {
    context.write("Type: tabgate autostart on, off or status.");
    return 1;
  }
  context.write(`Autostart is ${await context.autostart.status()}.`);
  return 0;
};

/** The running program installs, so that it ends first. */
const install = async ({ client, updates }: SubcommandContext): Promise<void> => {
  if (await client.read()) {
    await client.send("POST", "/control/update/install");
  } else {
    await updates.install();
  }
};

const update: Subcommand = async (context, [action]) => {
  const { updates, version, write } = context;
  await updates.check();
  const { available, canInstall, problem } = updates.view();
  if (problem || !available) {
    write(problem ?? `tabgate ${version} is the newest version.`);
    return problem ? 1 : 0;
  }
  write(`Version ${available} is there.`);
  if (action === "check") {
    return 0;
  }
  if (!canInstall) {
    write(`Download it from ${RELEASES_URL}`);
    return 0;
  }
  if (await context.confirm(`Download and install ${available}? (y/N) `)) {
    await install(context);
    write("The installer started.");
  }
  return 0;
};

/** The installer adds its folder here, so that `tabgate` works by name. */
const userPath: Subcommand = async (context, [action]) => {
  if (action !== "add" && action !== "remove") {
    context.write("Type: tabgate path add, or tabgate path remove.");
    return 1;
  }
  const isChanged = await context.userPath[action]();
  const done = action === "add" ? "tabgate is now on your PATH." : "tabgate left your PATH.";
  context.write(isChanged ? `${done} Open a new terminal.` : "Your PATH did not need a change.");
  return 0;
};

/** The program itself: start, stop, look at it and keep it up to date. */
export const PROGRAM_SUBCOMMANDS: Readonly<Record<string, Subcommand>> = {
  autostart,
  open,
  path: userPath,
  start,
  status,
  stop,
  update,
  url,
};
