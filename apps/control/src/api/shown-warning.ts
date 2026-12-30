const SHOWN = /&warning=(flow|gemini)$/;

/** The site whose warning the address asks to show. Read it before the session clears it. */
export const readShownWarning = (hash: string): string | undefined => SHOWN.exec(hash)?.[1];
