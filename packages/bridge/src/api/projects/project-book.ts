import { z } from "zod";
import { flowProjectPathSchema, type FlowProjectPath } from "@packages/protocol/flow-project";
import { readJsonFile, writeJsonFile } from "../../json-file";
import type { FlowProjectStore } from "../pictures/flow-project";
import { projectNameSchema } from "../tabgate-headers";

const projectSchema = z.object({
  app: z.string(),
  /** Null until Flow made one. */
  flowProject: flowProjectPathSchema.nullable(),
  name: projectNameSchema,
});
export type Project = z.infer<typeof projectSchema>;

/** Where the host keeps the named projects. */
export interface ProjectStore {
  read: () => readonly Project[];
  write: (projects: readonly Project[]) => void;
}

const fileSchema = z.array(projectSchema);

/** Keeps the projects in a JSON file. Without a readable one, Flow gets new projects. */
export const createProjectFile = (file: string): ProjectStore => ({
  read: () => {
    try {
      return readJsonFile(file, fileSchema) ?? [];
    } catch {
      return [];
    }
  },
  write: (projects) => {
    writeJsonFile(file, projects);
  },
});

/** The named Flow projects. Each belongs to one app. */
export interface ProjectBook {
  find: (appId: string, name: string) => Project | undefined;
  /** Creates the name when it is unknown. Without a path, what is known stays. */
  put: (appId: string, name: string, flowProject?: FlowProjectPath) => Project;
  /** Where the pictures of this name go. Creates the name when it is unknown. */
  target: (appId: string, name: string) => FlowProjectStore;
}

export const createProjectBook = (store?: ProjectStore): ProjectBook => {
  let projects = [...(store?.read() ?? [])];

  const find = (appId: string, name: string): Project | undefined =>
    projects.find((project) => project.app === appId && project.name === name);

  const put: ProjectBook["put"] = (appId, name, flowProject) => {
    const known = find(appId, name);
    const next = { app: appId, flowProject: flowProject ?? known?.flowProject ?? null, name };
    if (known?.flowProject === next.flowProject) {
      return known;
    }
    projects = [...projects.filter((project) => project !== known), next];
    try {
      store?.write(projects);
    } catch {
      // Kept until the program closes. The app knows its project and can name it again.
    }
    return next;
  };

  return {
    find,
    put,
    target: (appId, name) => {
      put(appId, name);
      return {
        read: () => find(appId, name)?.flowProject ?? undefined,
        write: (path) => {
          put(appId, name, path);
        },
      };
    },
  };
};
