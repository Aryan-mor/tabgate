import { z } from "zod";
import { flowProjectPathSchema, type FlowProjectPath } from "@packages/protocol/flow-project";
import { readJsonFile, writeJsonFile } from "../../json-file";
import {
  accountProjectFields,
  projectFor,
  withOpened,
  type KeptProject,
} from "../projects/kept-project";

/** The Flow project of one target, as a job sees it. */
export interface FlowProjectStore {
  read: (account?: string) => FlowProjectPath | undefined;
  write: (path: FlowProjectPath, account?: string) => void;
}

/** Where the host keeps the projects that all pictures of the API go into. */
export interface FlowProjectFile {
  read: () => KeptProject | undefined;
  write: (kept: KeptProject) => void;
}

const fileSchema = z.object({ ...accountProjectFields, path: flowProjectPathSchema });

/** Keeps the project in a JSON file. Without a readable one, Flow gets a new project. */
export const createFlowProjectFile = (file: string): FlowProjectFile => ({
  read: () => {
    try {
      const saved = readJsonFile(file, fileSchema);
      if (!saved) {
        return undefined;
      }
      const { path, ...accounts } = saved;
      return { ...accounts, flowProject: path };
    } catch {
      return undefined;
    }
  },
  write: ({ flowProject, ...accounts }) => {
    writeJsonFile(file, { ...accounts, path: flowProject });
  },
});

/** Remembers the project while the server runs, also when it cannot be saved. */
export const rememberFlowProject = (store?: FlowProjectFile): FlowProjectStore => {
  let current: KeptProject = store?.read() ?? { flowProject: null };
  return {
    read: (account) => projectFor(current, account),
    write: (path, account) => {
      current = withOpened(current, path, account);
      try {
        store?.write(current);
      } catch {
        // Only a restart forgets it, and then Flow gets a new project.
      }
    },
  };
};
