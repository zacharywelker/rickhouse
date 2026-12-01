/**
 * What a fix of a label or bottle writes, from what a row sent: the request body for the bulk editor's partial saves
 * (`patchLabelRow`, `patchBottleRow`), which validate every value with the forms' own rules. Pure: this only decides which
 * fields a pill may write and whether what was sent is worth sending; the save says whether it is valid.
 */

export type RecordChange = { raw: Record<string, unknown> } | { error: string };

/** The trimmed text, "" when nothing was sent, or null when it is longer than allowed. */
const text = (value: unknown, max: number): string | null => {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length <= max ? trimmed : null;
};

const TOO_LONG = { error: "That is too long." } as const;

/**
 * `hidden` is the label form's own hidden-field set for this label (`hiddenFields`), so an age box the form does not show
 * is never written: the save would drop it without a word and the row would stay.
 */
export function recordChanges(tab: "labels" | "bottles", field: string, values: Record<string, unknown>, hidden: ReadonlySet<string> = new Set()): RecordChange {
  switch (`${tab}:${field}`) {
    case "labels:msrp": {
      const msrp = text(values.msrp, 20);
      if (msrp === null) return TOO_LONG;
      return msrp ? { raw: { msrp } } : { error: "Enter the MSRP." };
    }
    case "labels:proof": {
      const proof = text(values.proof, 20);
      if (proof === null) return TOO_LONG;
      return proof ? { raw: { proof } } : { error: "Enter the proof." };
    }
    case "labels:age": {
      if (values.nas === true) {
        return hidden.has("isNas") ? { error: "That kind of label has no NAS setting. Enter its age instead." } : { raw: { isNas: true } };
      }
      const years = text(values.ageYears, 10);
      const months = text(values.ageMonths, 10);
      if (years === null || months === null) return TOO_LONG;
      if (!years && !months) return { error: "Enter an age, or say it is NAS." };
      const raw: Record<string, unknown> = {};
      if (years) {
        if (hidden.has("ageYears")) return { error: "This label takes its age in months, not years." };
        raw.ageYears = years;
      }
      if (months) {
        if (hidden.has("ageMonths")) return { error: "This label takes its age in years, not months." };
        if (!/^\d{1,4}$/.test(months)) return { error: "Months are a whole number." };
        raw.ageMonths = Number(months);
      }
      return { raw };
    }
    case "bottles:price": {
      if (values.gift === true) return { raw: { acquisition: "gift" } };
      const pricePaid = text(values.pricePaid, 20);
      if (pricePaid === null) return TOO_LONG;
      return pricePaid ? { raw: { pricePaid } } : { error: "Enter the price, or say it was a gift." };
    }
    case "bottles:store": {
      const id = text(values.storeId, 12);
      return id && /^\d+$/.test(id) && Number(id) > 0 ? { raw: { storeId: Number(id) } } : { error: "Choose a store." };
    }
    case "bottles:date": {
      const date = text(values.dateAcquired, 10);
      const parsed = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
      const real = parsed !== null && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
      return real ? { raw: { dateAcquired: date } } : { error: "Enter the date it was acquired." };
    }
    default:
      return { error: "That request did not make sense. Reload the page and try again." };
  }
}
