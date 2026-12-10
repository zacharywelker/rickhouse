import type { FieldGroup } from "@/db/schema";
import { writableFields } from "./fields";
import type { CategoryKind } from "./rules";
import { isGinKind } from "./gin-details";
import { BRANDY_MINIMUM_YEARS, isAgaveKind, isFrenchBrandy } from "./spirit-details";

/**
 * The label facts a spirit can have: what a save of a label of that spirit writes, and so what the sheet lets a person
 * type. One rule, used by the server's patch and by the editor, so a cell is never editable where the save would drop it.
 * `kind` is the category's kind (bourbon, tequila, gin…), which narrows `fieldGroup` further for a few fields.
 */
export function writableLabelFacts(fieldGroup: FieldGroup | "other", kind: CategoryKind): Set<string> {
  const allowed = writableFields(fieldGroup);
  if (!isAgaveKind(kind)) allowed.delete("tequilaClass");
  if (!BRANDY_MINIMUM_YEARS[kind]) allowed.delete("brandyGrade");
  if (!isGinKind(kind)) allowed.delete("ginStyle");
  if (kind !== "calvados") allowed.delete("calvadosAppellation");
  if (kind !== "mezcal") { allowed.delete("mezcalProduction"); allowed.delete("mezcalFlavorMethod"); }
  if (kind !== "armagnac" && kind !== "calvados") allowed.delete("brandyVintageYear");
  if (kind !== "pisco") allowed.delete("isMostoVerde");
  // Aged gin is a gin's own flag, and a gin has no barrel dates or age statement.
  if (!isGinKind(kind)) allowed.delete("isAgedGin");
  if (isGinKind(kind)) {
    allowed.delete("barrelFilledOn");
    allowed.delete("bottledOn");
    allowed.delete("ageStatement");
    allowed.delete("ageDays");
  }
  if (isAgaveKind(kind)) {
    allowed.delete("barrelFilledOn");
    allowed.delete("bottledOn");
    allowed.delete("isNas");
  }
  if (kind === "tequila") allowed.delete("ageStatement");
  // Cask strength is not offered for agave and gin, and NAS not for Cognac, Armagnac and Calvados (the matrix, section 7);
  // the web form hides them and the phone and the sheet must not write them either.
  if (isAgaveKind(kind) || isGinKind(kind)) allowed.delete("isCaskStrength");
  if (isFrenchBrandy(kind)) allowed.delete("isNas");
  // Always single barrel is not offered for vodka, amaro or liqueur (rum and gin only when aged, which the sheet and the patch check with the label's own flags).
  if (fieldGroup === "vodka" || fieldGroup === "amaro" || fieldGroup === "liqueur") allowed.delete("alwaysSingleBarrel");
  // Regions belong to Scotch (the web form only shows them there); anything sent for another kind is ignored.
  if (kind !== "scotch") allowed.delete("regions");
  // Still proof is off the forms (retired) but the phone still sends it for agave until it is updated: keep taking it.
  if (fieldGroup === "agave") allowed.add("isStillProof");
  return allowed;
}
