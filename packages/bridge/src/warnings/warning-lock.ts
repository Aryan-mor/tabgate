import { randomUUID } from "node:crypto";

export const SITES = ["flow", "gemini"] as const;
export type Site = (typeof SITES)[number];

export const SITE_NAMES = { flow: "Flow", gemini: "Gemini" } as const satisfies Record<
  Site,
  string
>;

/** One warning. The id tells whether a person looked at this one or an older one. */
export interface SiteWarning {
  id: string;
  message: string;
}

/** Where the host keeps the warnings, so that they are still there after a restart. */
export interface WarningStore {
  read: () => ReadonlyMap<Site, SiteWarning>;
  write: (warnings: ReadonlyMap<Site, SiteWarning>) => void;
}

/** A warning of a site about limits or unusual activity. Nothing starts there while it is kept. */
export interface WarningLock {
  find: (site: Site) => SiteWarning | undefined;
  lock: (site: Site, problem: string) => void;
  /** What the site warned about, until a person looked at it. */
  read: (site: Site) => string | undefined;
  /** Only after a person's click on the host's own page or window. Never for another program. */
  unlock: (site: Site) => void;
}

export const createWarningLock = (
  store?: WarningStore,
  onChange: () => void = () => undefined,
): WarningLock => {
  const warnings = new Map(store?.read());

  const save = (): void => {
    try {
      store?.write(warnings);
    } catch {
      // The lock still holds until the app closes, and the report must go on to the job.
    }
  };

  return {
    find: (site) => warnings.get(site),
    lock: (site, problem) => {
      warnings.set(site, { id: randomUUID(), message: problem });
      save();
      onChange();
    },
    read: (site) => warnings.get(site)?.message,
    unlock: (site) => {
      if (warnings.delete(site)) {
        save();
        onChange();
      }
    },
  };
};
