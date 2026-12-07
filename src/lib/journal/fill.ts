/** Describe fill using the journal's coarse bands, with sealed status taking priority. */
export function fillWords(pct: number, sealed: boolean): string {
  if (sealed) return "Sealed";
  if (pct <= 0) return "Empty";
  if (pct < 18) return "Almost gone";
  if (pct < 38) return "¼ full";
  if (pct < 63) return "½ full";
  if (pct < 88) return "¾ full";
  return "Full";
}
