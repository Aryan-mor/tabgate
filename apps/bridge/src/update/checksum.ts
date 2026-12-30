import { createHash } from "node:crypto";

export const CHECKSUMS_NAME = "SHA256SUMS";
/** The format of `sha256sum`: the hash, then the name, with `*` for a binary file. */
const LINE = /^([0-9a-fA-F]{64}) [ *](.+)$/;

/** Throws unless the list has this name with the hash of these bytes. */
export const verifyChecksum = (list: string, name: string, bytes: Uint8Array): void => {
  const expected = list
    .split(/\r?\n/)
    .map((line) => LINE.exec(line))
    .find((match) => match?.[2] === name)?.[1];
  if (!expected) {
    throw new Error(`The release has no checksum for ${name}. Nothing was installed.`);
  }
  if (createHash("sha256").update(bytes).digest("hex") !== expected.toLowerCase()) {
    throw new Error(`The download of ${name} is damaged or changed. Nothing was installed.`);
  }
};
