import {
  collectFiles,
  type AnnouncedFile,
  type BinaryFile,
  type FileCollector,
} from "@packages/protocol/files";

/** Takes the one file that a job reports: first what it is, then its parts. */
export const createFileReceiver = <Type extends string>(
  onFile: (file: BinaryFile<Type>) => void,
): {
  add: (data: string) => void;
  announce: (info: AnnouncedFile<Type>) => void;
} => {
  let collector: FileCollector<Type> | undefined;
  return {
    add: (data) => {
      if (!collector) {
        throw new Error("A part of a file came before the file was announced.");
      }
      collector.add(data);
      const [file] = collector.files() ?? [];
      if (file) {
        onFile(file);
      }
    },
    announce: (info) => {
      collector = collectFiles([info]);
    },
  };
};
