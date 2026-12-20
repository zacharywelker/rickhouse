export type SelectionKind = "Single Barrel" | "Private Selection";

export function bottleSelection(
  bottle: { isSingleBarrel: boolean; isSingleBarrelPick: boolean },
  label: { alwaysSingleBarrel: boolean },
): SelectionKind | null {
  if (bottle.isSingleBarrelPick) return "Private Selection";
  if (bottle.isSingleBarrel || label.alwaysSingleBarrel) return "Single Barrel";
  return null;
}
