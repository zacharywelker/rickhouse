import { descriptorKey, WHEELS, type Wheel } from "@/lib/tasting-wheels";

/** Every descriptor in category, group and descriptor order, with its original text. */
export function flattenWheel(wheel: Wheel): { key: string; word: string; category: string }[] {
  return wheel.categories.flatMap((category) =>
    category.groups.flatMap((group) =>
      group.descriptors.map((word) => ({
        key: descriptorKey(wheel.id, category.name, group.name, word),
        word,
        category: category.name,
      })),
    ),
  );
}

/** Up to eight unchosen matches, with prefixes first and wheel order within each rank. */
export function findFlavors(all: ReturnType<typeof flattenWheel>, query: string, chosen: string[]): ReturnType<typeof flattenWheel> {
  const text = query.trim().toLowerCase();
  if (text === "") return [];
  const excluded = new Set(chosen);
  return all
    .filter(({ key, word }) => !excluded.has(key) && word.toLowerCase().includes(text))
    .sort((a, b) => Number(b.word.toLowerCase().startsWith(text)) - Number(a.word.toLowerCase().startsWith(text)))
    .slice(0, 8);
}

let wordsByKey: Map<string, string> | null = null;

/** Original wheel text when known, otherwise readable text from the stored key's last segment. */
export function flavorWord(key: string): string {
  if (wordsByKey === null) {
    wordsByKey = new Map();
    for (const wheel of Object.values(WHEELS)) {
      for (const { key, word } of flattenWheel(wheel)) wordsByKey.set(key, word);
    }
  }
  return wordsByKey.get(key) ?? key.split("/").pop()!.replace(/-/g, " ");
}
