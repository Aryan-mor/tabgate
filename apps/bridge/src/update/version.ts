const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

interface Version {
  numbers: number[];
  preRelease: string | undefined;
}

export const isVersion = (text: string): boolean => VERSION.test(text);

const parse = (text: string): Version => {
  const match = VERSION.exec(text);
  if (!match) {
    throw new Error(`Not a version: ${text}`);
  }
  const [, major, minor, patch, preRelease] = match;
  return { numbers: [major, minor, patch].map(Number), preRelease };
};

const comparePreRelease = (left: string | undefined, right: string | undefined): number => {
  if (left === right) {
    return 0;
  }
  // A pre-release comes before its release.
  if (left === undefined || right === undefined) {
    return left === undefined ? 1 : -1;
  }
  return left.localeCompare(right, "en", { numeric: true });
};

/** Above zero when `left` is newer, as in semantic versioning. */
export const compareVersions = (left: string, right: string): number => {
  const a = parse(left);
  const b = parse(right);
  const difference = a.numbers
    .map((part, index) => part - (b.numbers[index] ?? 0))
    .find((part) => part !== 0);
  return difference ?? comparePreRelease(a.preRelease, b.preRelease);
};
