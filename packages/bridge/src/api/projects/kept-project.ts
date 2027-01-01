import { z } from "zod";
import { flowProjectPathSchema, type FlowProjectPath } from "@packages/protocol/flow-project";

/** What is saved beside the last project once accounts are known. Older files have none of it. */
export const accountProjectFields = {
  /** By Google account, because a Flow project belongs to one. */
  accountProjects: z.record(z.string(), flowProjectPathSchema).optional(),
  /** A project whose account is not known yet. */
  unownedProject: flowProjectPathSchema.optional(),
};

/** The Flow projects of one target, such as a name of an app. */
export interface KeptProject {
  accountProjects?: Record<string, FlowProjectPath> | undefined;
  /** The one that was opened or chosen last, whatever its account. */
  flowProject: FlowProjectPath | null;
  unownedProject?: FlowProjectPath | undefined;
}

const isOwned = ({ accountProjects = {} }: KeptProject, path: FlowProjectPath): boolean =>
  Object.values(accountProjects).includes(path);

/** Without any account known, the last project can belong to any. */
const unownedOf = ({ accountProjects, flowProject, unownedProject }: KeptProject) =>
  accountProjects ? unownedProject : (flowProject ?? undefined);

/** The project that a job with this account opens. Without an account, the last one. */
export const projectFor = (
  kept: KeptProject,
  account: string | undefined,
): FlowProjectPath | undefined =>
  account === undefined
    ? (kept.flowProject ?? undefined)
    : (kept.accountProjects?.[account] ?? unownedOf(kept));

/** After Flow opened this project for a job. The projects of other accounts stay. */
export const withOpened = (
  kept: KeptProject,
  path: FlowProjectPath,
  account: string | undefined,
): KeptProject => {
  if (account === undefined) {
    const unownedProject = isOwned(kept, path) ? kept.unownedProject : path;
    return kept.accountProjects
      ? { ...kept, flowProject: path, unownedProject }
      : { flowProject: path };
  }
  const unowned = unownedOf(kept);
  return {
    accountProjects: { ...kept.accountProjects, [account]: path },
    flowProject: path,
    unownedProject: unowned === path ? undefined : unowned,
  };
};

/** After an app chose the project. One that was never seen is tried by every account. */
export const withChosen = (kept: KeptProject, path: FlowProjectPath): KeptProject => {
  if (!kept.accountProjects) {
    return { flowProject: path };
  }
  return isOwned(kept, path)
    ? { ...kept, flowProject: path }
    : { accountProjects: {}, flowProject: path, unownedProject: path };
};
