/** Words for comparing names: accents stripped (NFD), lowercase, punctuation removed, whitespace collapsed ("Rémy" and "Remy", "Maker's" and "Makers" match). */
const wordsOf = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);

/**
 * "Brand Label name" for display: the brand is not repeated when the label's name already starts with it as whole words, ignoring case, accents and
 * punctuation ("Weller" + "Weller 12" and "Maker's Mark" + "Makers Mark 46" print the name alone). The name is printed as written.
 */
export function labelFullName(brand: string, name: string): string {
  const b = brand.trim();
  const n = name.trim();
  if (b === "") return n;
  if (n === "") return b;
  const brandWords = wordsOf(b);
  const nameWords = wordsOf(n);
  if (brandWords.length > 0 && brandWords.every((word, i) => nameWords[i] === word)) return n;
  return `${b} ${n}`;
}
