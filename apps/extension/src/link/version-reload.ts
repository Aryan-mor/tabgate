export interface ReloadAttemptStore {
  read: () => Promise<string | undefined>;
  remove: () => Promise<void>;
  write: (version: string) => Promise<void>;
}

export interface VersionReloaderOptions {
  currentVersion: string;
  reload: () => void;
  store: ReloadAttemptStore;
}

const VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;

/** Parses a `major.minor.patch` version string, returning undefined for any other format. */
export const parseVersion = (version: string): readonly [number, number, number] | undefined => {
  const match = VERSION_PATTERN.exec(version.trim());
  if (!match) {
    return undefined;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

/** True when `candidate` is strictly newer than `current` by `major.minor.patch`. */
export const isNewerVersion = (candidate: string, current: string): boolean => {
  const next = parseVersion(candidate);
  const mine = parseVersion(current);
  if (!next || !mine) {
    return false;
  }
  for (let index = 0; index < 3; index += 1) {
    const a = next[index] ?? 0;
    const b = mine[index] ?? 0;
    if (a !== b) {
      return a > b;
    }
  }
  return false;
};

/**
 * Reloads the extension once when the local bridge reports a newer version, guarded by persistent
 * storage so a stale unpacked folder can never cause a reload loop.
 */
export const createVersionReloader = ({
  currentVersion,
  reload,
  store,
}: VersionReloaderOptions): ((bridgeVersion: string | undefined) => Promise<boolean>) => {
  return async (bridgeVersion) => {
    if (bridgeVersion === undefined) {
      return false;
    }
    if (bridgeVersion === currentVersion) {
      await store.remove();
      return false;
    }
    if (!isNewerVersion(bridgeVersion, currentVersion)) {
      return false;
    }
    const attempted = await store.read();
    if (attempted === bridgeVersion) {
      return false;
    }
    await store.write(bridgeVersion);
    console.info(`[tabgate] Reloading extension for bridge ${currentVersion} -> ${bridgeVersion}`);
    reload();
    return true;
  };
};
