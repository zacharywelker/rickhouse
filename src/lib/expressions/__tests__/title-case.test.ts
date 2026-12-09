import { describe, expect, it } from "vitest";
import { titleCase } from "../title-case";

describe("titleCase", () => {
  it.each([
    ["pays d'auge", "Pays d'auge"],
    ["Pays d'Auge", "Pays d'Auge"],
    ["Hors d'Âge", "Hors d'Âge"],
    ["eau de vie", "Eau de Vie"],
    ["cask strength", "Cask Strength"],
    ["bottled-in-bond", "Bottled-in-Bond"],
    ["Bottled-in-Bond", "Bottled-in-Bond"],
    ["madurado en vidrio", "Madurado en Vidrio"],
    ["aged / base", "Aged / Base"],
    ["spiced / flavored rum", "Spiced / Flavored Rum"],
    ["medium-bodied", "Medium-Bodied"],
    ["NAS · 12 yr · Kentucky", "NAS · 12 yr · Kentucky"],
    ["6–7 yr", "6–7 yr"],
    ["VSOP · France", "VSOP · France"],
    ["vanilla, cinnamon", "Vanilla, Cinnamon"],
    ["the old tom", "The Old Tom"],
    ["single barrel", "Single Barrel"],
    ["american single malt", "American Single Malt"],
  ])("%j becomes %j", (input, expected) => {
    expect(titleCase(input)).toBe(expected);
  });

  it("leaves an empty string empty", () => {
    expect(titleCase("")).toBe("");
  });

  it("is idempotent", () => {
    for (const input of ["eau de vie", "bottled-in-bond", "the old tom", "NAS · 12 yr", "madurado en vidrio"]) {
      expect(titleCase(titleCase(input))).toBe(titleCase(input));
    }
  });
});
