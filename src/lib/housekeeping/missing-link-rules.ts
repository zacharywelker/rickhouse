import type { FieldGroup } from "@/db/schema";
import type { CategoryKind } from "@/lib/expressions/rules";
import { hasMashbillPicker } from "@/lib/expressions/link-rules";

/** A label without a distillery needs one unless its brand is a non-distiller producer. */
export function labelNeedsDistillery(input: { isNdp: boolean; hasDistillery: boolean }): boolean {
  return !input.isNdp && !input.hasDistillery;
}

/** Ask for a missing mashbill only when the form offers it and no distillery is undisclosed. */
export function labelNeedsMashbill(input: { fieldGroup: FieldGroup; kind?: CategoryKind | null; singleMalt: boolean; hasMashbill: boolean; anyUndisclosed: boolean }): boolean {
  return hasMashbillPicker(input.fieldGroup, input.singleMalt, input.kind ?? null) && !input.hasMashbill && !input.anyUndisclosed;
}
