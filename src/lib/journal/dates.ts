const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-03" to "December 2026", read from the string so no time zone can shift the day. */
export const monthOf = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** "2026-12-03" to "Dec 3". */
export const shortDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]!.slice(0, 3)} ${Number(iso.slice(8, 10))}`;
/** "2026-12-03" to "Dec 3, 2026". */
export const fullDate = (iso: string) => `${shortDate(iso)}, ${iso.slice(0, 4)}`;
