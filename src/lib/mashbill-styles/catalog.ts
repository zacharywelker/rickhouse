export const FAMILIES = [
  { key: "malt-100", name: "100% Malt", styles: [] },
  { key: "pot-still", name: "Pot Still", styles: [] },
  { key: "malt-whiskey", name: "Malt Whiskey", styles: [] },
  { key: "rye-whiskey", name: "Rye Whiskey", styles: [
    { key: "barely-legal-rye", name: "Barely legal rye" },
    { key: "standard-rye", name: "Standard rye" },
    { key: "high-rye-whiskey", name: "High-rye" },
  ] },
  { key: "wheat-whiskey", name: "Wheat Whiskey", styles: [] },
  { key: "other-grain-whiskey", name: "Other Grain Whiskey", styles: [] },
  { key: "uncommon-grain-bourbon", name: "Uncommon Grain Bourbon", styles: [] },
  { key: "four-grain-bourbon", name: "Four Grain Bourbon", styles: [] },
  { key: "wheated-bourbon", name: "Wheated Bourbon", styles: [
    { key: "traditional-wheat", name: "Traditional wheat" },
    { key: "medium-wheat", name: "Medium wheat" },
    { key: "high-wheat", name: "High wheat" },
  ] },
  { key: "rye-recipe-bourbon", name: "Rye-recipe Bourbon", styles: [
    { key: "traditional-rye", name: "Traditional rye" },
    { key: "medium-rye", name: "Medium rye" },
    { key: "high-rye", name: "High rye" },
  ] },
  { key: "corn", name: "Corn", styles: [] },
  { key: "other", name: "Other", styles: [] },
] as const;

type Family = (typeof FAMILIES)[number];
export type FamilyKey = Family["key"];
export type StyleKey = Family["styles"][number]["key"];
export type Assignment = { family: FamilyKey | "unknown"; style: StyleKey | null };

export const UNKNOWN: Assignment = { family: "unknown", style: null };

/** Reads stored keys and returns Unknown for an absent family or an invalid key. */
export function readAssignment(family: string | null, style: string | null): Assignment {
  const entry = FAMILIES.find(({ key }) => key === family);
  if (!entry) return UNKNOWN;
  if (style === null) return { family: entry.key, style: null };
  const level = entry.styles.find(({ key }) => key === style);
  return level ? { family: entry.key, style: level.key } : UNKNOWN;
}

export function assignmentLabel(assignment: Assignment): string {
  const family = FAMILIES.find(({ key }) => key === assignment.family);
  if (!family) return "Unknown";
  const style = family.styles.find(({ key }) => key === assignment.style);
  return style ? `${family.name} · ${style.name}` : family.name;
}

export function choiceOf(assignment: Assignment): string {
  if (assignment.family === "unknown") return "";
  return assignment.style === null ? assignment.family : `${assignment.family}/${assignment.style}`;
}

/** Automatic is null. An invalid choice is undefined. */
export function parseChoice(raw: string): Assignment | null | undefined {
  if (raw === "") return null;
  const [family, style = null, ...extra] = raw.split("/");
  if (extra.length > 0) return undefined;
  const assignment = readAssignment(family ?? null, style);
  return assignment.family === "unknown" ? undefined : assignment;
}
