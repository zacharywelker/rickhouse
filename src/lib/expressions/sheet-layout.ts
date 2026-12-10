/**
 * The rows of the data-sheet look (design: 2026-11-25-data-sheet-forms-design.md), from the mockup `00-data-sheet-layout.png`.
 * Only fields and tokens the form already draws: a field or token named here is drawn in that row; a field the section has that
 * is named in no row is drawn in a row of its own at the end, so a new field is never lost. Tokens: "@proof" Proof and ABV,
 * "@age" the years / months / days group, "@dates" the two dates with their age helper, "@tier" Navy Strength or Overproof.
 * A row draws only the fields this spirit has (the form's rules decide), and no row at all when it has none.
 */
export type SheetRowSpec = { label: string; items: ReadonlyArray<string> };

export const SHEET_LAYOUT: Readonly<Record<string, ReadonlyArray<SheetRowSpec>>> = {
  // One panel, in the mockup's order: identity, strength and per-spirit fields together.
  label: [
    { label: "Name", items: ["brandId", "name", "categoryId", "slug"] },
    { label: "Strength", items: ["proof", "isCaskStrength", "alwaysSingleBarrel", "isBottledInBond", "@tier", "isStraight"] },
    { label: "Size and price", items: ["sizeMl", "msrp", "upc"] },
    // "|" starts a second group: the row is one line when it fits, and breaks there (never inside a group) when it does not.
    { label: "Age", items: ["calvadosAppellation", "tequilaClass", "brandyGrade", "brandyVintageYear", "isAgedGin", "isAged", "ageYears", "|", "ageStatement", "isNas", "@inferred", "barrelFilledOn", "bottledOn", "@dates"] },
    { label: "Aging", items: ["tropicalYears", "continentalYears", "isSolera", "soleraLowYears", "soleraHighYears"] },
    { label: "Distilled by", items: ["@distilleries"] },
    { label: "Ingredients", items: ["@ingredients"] },
    { label: "Mashbill", items: ["@mashbills"] },
    { label: "Finish", items: ["@finishes"] },
    { label: "Regions", items: ["@regions"] },
    { label: "Agave", items: ["mezcalProduction", "cookingMethod", "extraction", "isAdditiveFree"] },
    { label: "Flavor", items: ["mezcalFlavorMethod"] },
    { label: "Details", items: ["amaroStyle", "dairyStatus", "marque", "esterGl", "sugarGPerL", "isMostoVerde"] },
  ],
};

/** The sections the "label" panel stands for, which the data-sheet look draws as that one panel. */
export const LABEL_PANEL_SECTIONS: ReadonlyArray<string> = ["identity", "strength"];

/** The new look draws these sections' fields in the rows above and the More line, not as sections of their own. */
export const PER_SPIRIT_SECTIONS: ReadonlyArray<string> = ["still", "process", "rum", "gin", "agave", "brandy", "amaro", "liqueur"];

export type MoreItem = { id: string; label: string; fields: ReadonlyArray<string> };

/** Regions, Vintage and TTB approval are not here yet (they come with the tables slice). */
export const SHEET_MORE: ReadonlyArray<MoreItem> = [
  { id: "process", label: "Production", fields: ["ginStyle", "isNonChillFiltered", "isChillFiltered", "isAdditiveFree", "entryProof", "peatStatus", "colorAdded", "charLevel", "cooperageId", "stillType"] },
  { id: "description", label: "Description", fields: ["description"] },
];

export const MORE_FIELDS = SHEET_MORE.flatMap((item) => item.fields);

/** What a chip says, where the mockup words it differently from the form's field label ("+ UPC", "Statement", "+ Bottled date"). */
export const CHIP_LABELS: Readonly<Record<string, string>> = {
  upc: "UPC",
  ageStatement: "Statement",
  barrelFilledOn: "Distilling Date",
  bottledOn: "Bottled date",
};

/** The fields a section's layout names, tokens left out. */
export const layoutFields = (sectionId: string): string[] =>
  (SHEET_LAYOUT[sectionId] ?? []).flatMap((row) => row.items).filter((item) => !item.startsWith("@") && item !== "|");
