/** Bottle statuses the Journal composer offers (the shelf: nav search's `isOwnedNow`). A tasting may only be started from one of these. */
export const LOGGABLE_STATUSES = ["owned", "open"] as const;

export const canLogTasting = (status: string): boolean => (LOGGABLE_STATUSES as readonly string[]).includes(status);
