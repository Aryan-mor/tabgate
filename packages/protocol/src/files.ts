import { FILE_PART_BYTES } from "./limits";
import type { PictureMediaType } from "./picture-options";
import type { VideoMediaType } from "./videos";

export interface BinaryFile<Type extends string = string> {
  bytes: Uint8Array<ArrayBuffer>;
  mediaType: Type;
}
export type PictureFile = BinaryFile<PictureMediaType>;
export type VideoFile = BinaryFile<VideoMediaType>;

/** What is announced before the bytes of a file. */
export interface AnnouncedFile<Type extends string = string> {
  bytes: number;
  mediaType: Type;
}

export const toFileInfo = <Type extends string>({
  bytes,
  mediaType,
}: BinaryFile<Type>): AnnouncedFile<Type> => ({ bytes: bytes.length, mediaType });

/** The file as base64 texts that each fit in one message. */
export const splitFile = ({ bytes }: Pick<BinaryFile, "bytes">): string[] =>
  Array.from({ length: Math.ceil(bytes.length / FILE_PART_BYTES) }, (_value, index) => {
    const part = bytes.subarray(index * FILE_PART_BYTES, (index + 1) * FILE_PART_BYTES);
    return btoa(Array.from(part, (byte) => String.fromCodePoint(byte)).join(""));
  });

export interface FileCollector<Type extends string = PictureMediaType> {
  /** Takes the next part. Throws when it is longer than what was announced. */
  add: (data: string) => void;
  /** The files once every byte arrived. */
  files: () => BinaryFile<Type>[] | undefined;
}

/** Puts announced files together from their parts, which arrive in order. */
export const collectFiles = <Type extends string>(
  infos: readonly AnnouncedFile<Type>[],
): FileCollector<Type> => {
  const files = infos.map(({ bytes, mediaType }) => ({ bytes: new Uint8Array(bytes), mediaType }));
  let current = 0;
  let offset = 0;

  return {
    add: (data) => {
      const target = files[current]?.bytes;
      const part = Uint8Array.from(atob(data), (char) => char.codePointAt(0) ?? 0);
      if (!target || offset + part.length > target.length) {
        throw new Error("A file is longer than announced.");
      }
      target.set(part, offset);
      offset += part.length;
      if (offset === target.length) {
        current += 1;
        offset = 0;
      }
    },
    files: () => (current === files.length ? files : undefined),
  };
};
