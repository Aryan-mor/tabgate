export type SchemeAction = "open" | "start";

/**
 * Any web page can trigger `tabgate://`, so it only opens or starts the program and takes nothing
 * else: no parameter, no path, and never an approval.
 */
export const parseSchemeUrl = (url: string): SchemeAction | undefined => {
  const action = /^tabgate:\/\/(open|start)\/?$/.exec(url)?.[1];
  return action === "open" || action === "start" ? action : undefined;
};
