"use client";

import * as React from "react";
import { createdOptionAction, saveEntityEditAction, saveResourceAction } from "@/app/(app)/admin/actions";
import { GrainEditor, type GrainRow } from "@/components/admin/grain-editor";
import { MashbillStyleSelect } from "@/components/admin/mashbill-style-select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { editFormData } from "@/lib/admin/popup-edit";
import { tidyName, titleCase, type Problem } from "@/lib/admin/popup-problems";
import { IDLE_RESULT, type Option } from "@/lib/admin/types";
import { mashbillProblems } from "@/lib/mashbills";
import { cn } from "@/lib/utils";
import { PopupRow as Row, PopupShell, type PopupEdit } from "./popup-shell";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "bourbon" or "rye" when the label is one: a recipe that does not fit it gets a warning. */
  category: string | null;
  /** Creating: what to do with the new row. Absent when editing. */
  onCreated?: (option: Option) => void;
  /** Editing an existing mashbill instead of adding one. */
  edit?: PopupEdit;
};

/** The recipe a loaded mashbill carries, as the editor's rows; one empty row when it has none. */
function loadedGrains(raw: unknown): GrainRow[] {
  try {
    const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : [];
    const rows = Array.isArray(parsed)
      ? parsed.flatMap((row: unknown) => {
          const item = row as { grain?: unknown; percent?: unknown };
          return typeof item?.grain === "string" ? [{ grain: item.grain, percent: String(item.percent ?? "") }] : [];
        })
      : [];
    return rows.length > 0 ? rows : [{ grain: "", percent: "" }];
  } catch {
    return [{ grain: "", percent: "" }];
  }
}

/** One line under the toggles, saying what the switched-on state means. */
function kindHint(secret: boolean, generic: boolean, partial: boolean): string {
  if (generic) return "No recipe, just a name and a style.";
  if (secret) return "A secret recipe. Give it a reference name; its ingredients can stay empty until you have an estimate.";
  if (partial) return "Only some grains are published. The shares may add up to less than 100%.";
  return "A recipe with its grains and shares. Switch one on if it is secret, only a style, or partly known.";
}

/**
 * Add mashbill: secret, Generic and partial disclosure as toggle chips, the name only where it is needed, and
 * the ingredients as rows with a running total. Everything that is wrong is in the footer. Opened from the mashbill
 * picker's "Add a new mashbill".
 */
export function MashbillDialog(props: Props) {
  return props.open ? <MashbillDialogBody {...props} /> : null;
}

function MashbillDialogBody({ onOpenChange, category, onCreated, edit }: Props) {
  const loaded = edit?.initial.values;
  const [isSecret, setSecret] = React.useState(loaded?.isSecret === true);
  const [isGeneric, setGeneric] = React.useState(loaded?.isGeneric === true);
  const [isPartial, setPartial] = React.useState(loaded?.isPartial === true);
  const [name, setName] = React.useState(typeof loaded?.name === "string" ? loaded.name : "");
  const [rows, setRows] = React.useState<GrainRow[]>(() => loadedGrains(loaded?.grains));
  const [styleChoice, setStyleChoice] = React.useState(typeof loaded?.styleChoice === "string" ? loaded.styleChoice : "");
  const [notes, setNotes] = React.useState(typeof loaded?.notes === "string" ? loaded.notes : "");
  const [showNotes, setShowNotes] = React.useState(notes !== "");
  const storedName = typeof loaded?.name === "string" ? loaded.name : null;
  const usedBy = typeof edit?.initial.cells.uses === "number" ? edit.initial.cells.uses : 0;
  const [saving, setSaving] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const mounted = React.useRef(true);

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const named = isSecret || isGeneric;
  const problems: Problem[] = mashbillProblems({ isSecret, isGeneric, isPartial, name, grains: rows, category, styleChoice });
  if (serverError) problems.push({ text: serverError, blocking: false, notice: true });
  if (edit && usedBy > 0) {
    problems.push({ text: `Used by ${usedBy} label${usedBy === 1 ? "" : "s"}; changing the recipe changes them all.`, blocking: false, notice: true });
  }

  const touch = (change: () => void) => {
    change();
    setServerError(null);
  };

  async function save() {
    if (saving || problems.some((problem) => problem.blocking)) return;
    setSaving(true);
    setServerError(null);
    try {
      if (edit) {
        // A style has no recipe; empty rows are not ingredients.
        const grains = isGeneric ? [] : rows.filter((row) => row.grain.trim() !== "" || row.percent.trim() !== "");
        const form = editFormData(edit.initial.values, {
          isSecret,
          isGeneric,
          isPartial,
          name: named ? tidyName(name, storedName) : "",
          styleChoice,
          notes: notes.trim(),
          grains: JSON.stringify(grains),
        });
        const result = await (edit.follow ? saveEntityEditAction : saveResourceAction)("mashbills", edit.id, IDLE_RESULT, form);
        if (!mounted.current) return;
        if (!result.ok) setServerError(result.error);
        else {
          edit.onSaved();
          onOpenChange(false);
        }
        return;
      }
      const form = new FormData();
      if (isSecret) form.set("isSecret", "on");
      if (isGeneric) form.set("isGeneric", "on");
      if (isPartial) form.set("isPartial", "on");
      if (named && name.trim() !== "") form.set("name", titleCase(name));
      form.set("styleChoice", styleChoice);
      if (notes.trim() !== "") form.set("notes", notes.trim());
      // A style has no recipe; empty rows are not ingredients.
      const grains = isGeneric ? [] : rows.filter((row) => row.grain.trim() !== "" || row.percent.trim() !== "");
      form.set("grains", JSON.stringify(grains));
      const result = await saveResourceAction("mashbills", null, IDLE_RESULT, form);
      if (!mounted.current) return;
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      const created = result.createdId === undefined ? null : await createdOptionAction("mashbills", result.createdId);
      if (!mounted.current) return;
      if (created?.ok) {
        onCreated?.(created.option);
        onOpenChange(false);
      } else {
        setServerError("It was saved, but could not be chosen here. Close this and pick it from the list.");
      }
    } catch {
      if (mounted.current) setServerError("Could not reach the server. Try again.");
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <PopupShell
      title={edit ? "Edit mashbill" : "Add mashbill"}
      description={edit ? "Changes apply everywhere this is linked." : "Saved to your collection, and chosen here when you are done."}
      open
      onOpenChange={onOpenChange}
      problems={problems}
      saveLabel={edit ? "Save changes" : "Save mashbill"}
      saving={saving}
      onSave={() => void save()}
      footerLeft={
        edit ? (
          <button type="button" onClick={edit.onAllFields} className="shrink-0 text-sm underline underline-offset-2">
            All fields
          </button>
        ) : null
      }
    >
      <Row label="Kind">
        <div role="group" aria-label="Kind" className="flex flex-wrap gap-1.5">
          <Toggle
            label="Secret"
            on={isSecret}
            onToggle={() =>
              touch(() => {
                setSecret(!isSecret);
                if (!isSecret && isGeneric) {
                  setGeneric(false);
                  setStyleChoice("");
                }
              })
            }
          />
          <Toggle
            label="Generic"
            on={isGeneric}
            onToggle={() =>
              touch(() => {
                setGeneric(!isGeneric);
                // A pick made for one kind of mashbill does not carry over to the other.
                if (isGeneric) setStyleChoice("");
                if (!isGeneric) setSecret(false);
              })
            }
          />
          <Toggle label="Partial disclosure" on={isPartial} onToggle={() => touch(() => setPartial(!isPartial))} />
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">{kindHint(isSecret, isGeneric, isPartial)}</p>
      </Row>
      {named ? (
        <Row label="Name" htmlFor="mashbill-name">
          <Input
            id="mashbill-name"
            value={name}
            autoFocus
            placeholder={isGeneric ? "High Rye" : "Buffalo Trace Wheated"}
            onChange={(event) => touch(() => setName(event.target.value))}
            onBlur={() => setName(tidyName(name, storedName))}
          />
        </Row>
      ) : null}
      {isGeneric ? null : (
        <Row label="Ingredients">
          <GrainEditor rows={rows} onChange={(next) => touch(() => setRows(next))} isPartial={isPartial} inPopup />
        </Row>
      )}
      <Row label="Style" htmlFor="mashbill-style">
        <MashbillStyleSelect
          id="mashbill-style"
          value={styleChoice}
          onChange={(next) => touch(() => setStyleChoice(next))}
          isGeneric={isGeneric}
          isPartial={isPartial}
          grains={rows}
        />
      </Row>
      <Row label="More">
        {showNotes ? (
          <Textarea aria-label="Notes" value={notes} onChange={(event) => touch(() => setNotes(event.target.value))} />
        ) : (
          <button type="button" onClick={() => setShowNotes(true)} className="text-sm underline underline-offset-2">
            Notes
          </button>
        )}
      </Row>
    </PopupShell>
  );
}

function Toggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border border-foreground px-3 text-xs",
        on ? "bg-foreground text-background" : "bg-card hover:bg-muted",
      )}
    >
      {on ? <span aria-hidden="true">✓</span> : null}
      {label}
    </button>
  );
}
