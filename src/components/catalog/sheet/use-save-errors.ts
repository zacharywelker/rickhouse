"use client";

import * as React from "react";
import { LABEL_FIELDS } from "@/components/expressions/expression-form";
import { BOTTLE_FIELDS } from "@/lib/expressions/bottle-fields";
import { unshownErrors, type FieldError } from "@/lib/forms/unshown-errors";

export const NO_ERRORS = {
  label: {} as Record<string, string>,
  bottle: {} as Record<string, string>,
  message: null as string | null,
  /** Whether the message has been checked against what the page drew (see the effect in `useSaveErrors`). */
  checked: true,
};

/**
 * The save's errors. A failed save points at highlighted fields; any error the page did not draw (a field hidden for this
 * category, or one with no error slot) is named in the message instead of leaving it pointing at nothing.
 */
export function useSaveErrors(formRef: React.RefObject<HTMLFormElement | null>) {
  const [errors, setErrors] = React.useState(NO_ERRORS);
  React.useEffect(() => {
    if (errors.checked || !errors.message) return;
    const drawn = [...(formRef.current?.querySelectorAll<HTMLElement>("[role=alert]") ?? [])].map((el) => el.textContent?.trim() ?? "");
    const named = (errs: Record<string, string>, fields: { name: string; label?: string }[]): FieldError[] =>
      Object.entries(errs).map(([key, message]) => ({ key, message, label: fields.find((f) => f.name === key)?.label ?? key }));
    const unshown = unshownErrors([...named(errors.label, LABEL_FIELDS), ...named(errors.bottle, BOTTLE_FIELDS)], drawn);
    setErrors({ ...errors, checked: true, message: unshown.length > 0 ? `${errors.message} Also check: ${unshown.join("; ")}` : errors.message });
  }, [errors, formRef]);
  return [errors, setErrors] as const;
}
