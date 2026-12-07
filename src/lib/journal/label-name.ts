/** "Brand Label name" for display: the brand is not repeated when the label's name already starts with it as a whole word ("Weller" + "Weller 12" is "Weller 12"). */
export function labelFullName(brand: string, name: string): string {
  const b = brand.trim();
  const n = name.trim();
  if (b === "") return n;
  if (n === "") return b;
  const lower = n.toLowerCase();
  const prefix = b.toLowerCase();
  if (lower === prefix || (lower.startsWith(prefix) && /^[^\p{L}\p{N}]/u.test(n.slice(b.length)))) return n;
  return `${b} ${n}`;
}
