/**
 * Title Case for the Labels list (spec 5.5): values and controls read "Cask Strength", not "Cask strength".
 * Display only, never applied to what is stored.
 */
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "de", "del", "en", "for", "in", "of", "on", "or", "the", "to", "vs"]);

const SYMBOLS_ONLY = /^[^a-zA-Zà-ÿ]+$/;
const CAPITAL_AFTER_FIRST = /[A-ZÀ-Þ]/;
const LEADING_ACRONYM = /^[A-ZÀ-Þ]{2,}/;
const ELISION = /^[dl]'/;

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Tokens that are already how they should read: numbers, units, symbols, acronyms, and words carrying their own capitals. */
function keepsAsIs(token: string): boolean {
  return (
    token === "" ||
    /\d/.test(token) ||
    token === "yr" ||
    SYMBOLS_ONLY.test(token) ||
    CAPITAL_AFTER_FIRST.test(token.slice(1)) ||
    LEADING_ACRONYM.test(token) ||
    ELISION.test(token)
  );
}

export function titleCase(text: string): string {
  let first = true;
  return text
    .split(" ")
    .map((token) => {
      let out = token;
      if (!keepsAsIs(token)) {
        out = token
          .split("-")
          .map((part, index) => {
            const lower = part.toLowerCase();
            return SMALL_WORDS.has(lower) && !(first && index === 0) ? lower : capitalise(part);
          })
          .join("-");
      }
      if (!/^[·/–:]$/.test(token)) first = false;
      return out;
    })
    .join(" ");
}
