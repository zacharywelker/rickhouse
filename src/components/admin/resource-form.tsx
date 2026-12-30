"use client";

import { isScotchCountry } from "@/lib/places";
import * as React from "react";
import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogFooter } from "@/components/ui/dialog";
import { saveResourceAction } from "@/app/(app)/admin/actions";
import { IDLE_RESULT, type ActionResult, type AdminRow, type FieldSpec, type Option } from "@/lib/admin/types";
import { Field, initialFieldValues, type FieldValue } from "@/components/forms/field";
import { GrainEditor, parseGrainRows, type GrainRow } from "./grain-editor";
import { MashbillStyleSelect } from "./mashbill-style-select";
import { Label } from "@/components/ui/label";
import { INGREDIENT_KIND_LABELS } from "@/lib/expressions/ingredient-rules";
import type { IngredientKind } from "@/db/schema";

type FormValues = Record<string, FieldValue>;

export function ResourceForm({
  resourceKey,
  singular,
  fields,
  options,
  row,
  onSaved,
  initialValues,
  action,
}: {
  resourceKey: string;
  singular: string;
  fields: FieldSpec[];
  options: Record<string, Option[]>;
  row: AdminRow | null;
  onSaved: (createdId?: number) => void;
  /** Filled in on a new row, such as the name typed into a picker. */
  initialValues?: FormValues;
  action?: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
}) {
  const [values, setValues] = React.useState<FormValues>(() => ({
    ...initialFieldValues(fields, row?.values ?? null),
    ...initialValues,
  }));
  const [optionsByField, setOptionsByField] = React.useState(options);

  const [state, formAction, pending] = useActionState<ActionResult, FormData>(action ?? saveResourceAction.bind(null, resourceKey, row?.id ?? null), IDLE_RESULT);

  // IDLE_RESULT is `ok` with an empty message, so a real success is the one
  // that carries text. Without that distinction the dialog closes on mount.
  const saved = state.ok && state.message !== "";
  const createdId = state.ok ? state.createdId : undefined;
  React.useEffect(() => {
    if (saved) onSaved(createdId);
  }, [saved, createdId, onSaved]);

  const fieldErrors = !state.ok && state.fieldErrors ? state.fieldErrors : {};
  const set = (name: string, value: FieldValue) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    // Turning Generic off must not keep a style picked for the generic one.
    if (name === "isGeneric" && value !== true) setStyleChoice("");
  };

  // Mashbill grains are a list, not a field — they ride along in one hidden
  // input the editor maintains.
  const [styleChoice, setStyleChoice] = React.useState(() => String(row?.values?.styleChoice ?? ""));
  const [grains, setGrains] = React.useState<GrainRow[]>(() => parseGrainRows(row?.values?.grains));

  return (
    <form
      action={formAction}
      // A dialog opened from another form (a label's) sits inside it in React's tree; never submit that one too.
      onSubmit={(event) => event.stopPropagation()}
      className="flex min-h-0 flex-col"
    >
      <div className="grid min-h-0 grid-cols-1 gap-4 overflow-y-auto p-6 sm:grid-cols-2">
        {resourceKey === "ingredients" && row ? (
          <p className="col-span-full text-sm text-muted-foreground">
            Kind: {INGREDIENT_KIND_LABELS[String(values.kind) as IngredientKind] ?? ""}
          </p>
        ) : null}
        {/* A generic mashbill is a style with no recipe, so it has no grains to edit. */}
        {resourceKey === "mashbills" && values.isGeneric !== true ? (
          <GrainEditor rows={grains} onChange={setGrains} error={fieldErrors.grains} isPartial={values.isPartial === true} />
        ) : null}
        {resourceKey === "mashbills" ? (
          <div className="col-span-full flex flex-col gap-2">
            <Label htmlFor="mashbills-style">Style</Label>
            <input type="hidden" name="styleChoice" value={styleChoice} />
            <MashbillStyleSelect
              id="mashbills-style"
              value={styleChoice}
              onChange={setStyleChoice}
              isGeneric={values.isGeneric === true}
              isPartial={values.isPartial === true}
              grains={grains}
            />
          </div>
        ) : null}
        {fields
          .filter((field) => !field.showWhenAny || field.showWhenAny.some((name) => values[name] === true))
          .filter((field) => {
            if (resourceKey !== "distilleries") return true;
            const country = String(values.country ?? "").trim().toLocaleLowerCase();
            if (field.name === "region") return isScotchCountry(country);
            if (field.name === "dspNumber") return ["us", "usa", "united states", "united states of america"].includes(country);
            if (field.name === "nomNumber") return ["mx", "mexico", "méxico"].includes(country);
            return true;
          })
          .filter((field) => {
            if (resourceKey !== "ingredients") return true;
            // Kind is chosen once; Family only means something for a distillate.
            if (field.name === "kind") return row === null;
            if (field.name === "family") return values.kind === "distillate";
            return true;
          })
          .map((field) => (
          <React.Fragment key={field.name}>
            <Field
              spec={field}
              idPrefix={resourceKey}
              value={values[field.name] ?? ""}
              onChange={(next) => set(field.name, next)}
              error={fieldErrors[field.name]}
              options={optionsByField[field.name] ?? []}
              onOptionCreated={(option) =>
                setOptionsByField((prev) => ({
                  ...prev,
                  [field.name]: [...(prev[field.name] ?? []), option].sort((a, b) =>
                    a.label.localeCompare(b.label),
                  ),
                }))
              }
              excludeId={row?.id}
            />
          </React.Fragment>
        ))}

        {!state.ok && state.error ? (
          <p role="alert" className="col-span-full border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {state.error}
          </p>
        ) : null}
      </div>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={pending}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : null}
          {row ? `Save ${singular.toLowerCase()}` : `Add ${singular.toLowerCase()}`}
        </Button>
      </DialogFooter>
    </form>
  );
}
