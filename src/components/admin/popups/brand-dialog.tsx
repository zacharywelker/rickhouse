"use client";

import * as React from "react";
import { referenceOptionsAction, resourceFormSpecAction } from "@/app/(app)/admin/actions";
import { ReferenceCombobox } from "@/components/admin/reference-combobox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { editFormData } from "@/lib/admin/popup-edit";
import { tidyName, type Problem } from "@/lib/admin/popup-problems";
import type { Option } from "@/lib/admin/types";
import { PopupChip, PopupRow as Row, PopupShell, type PopupEdit } from "./popup-shell";
import { usePopupSave } from "./use-popup-save";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  /** Adding from a picker: what to do with the new row. */
  onCreated?: ((option: Option) => void) | undefined;
  /** Editing an existing brand instead of adding one. */
  edit?: PopupEdit | undefined;
};

/**
 * Add or edit a brand: the name on the label, the company behind it, and whether it is a non-distiller producer (it
 * sources its whiskey). The company picker's "Add details…" opens the company popup inside this one.
 */
export function BrandDialog(props: Props) {
  return props.open ? <BrandDialogBody {...props} /> : null;
}

function BrandDialogBody({ onOpenChange, initialName, onCreated, edit }: Props) {
  // Unique per popup, so a popup opened inside this one (the company's) never shares its ids.
  const id = React.useId();
  const loaded = edit?.initial.values;
  const storedName = typeof loaded?.name === "string" ? loaded.name : null;
  const [name, setName] = React.useState(storedName ?? initialName);
  const [companyId, setCompanyId] = React.useState<number | null>(typeof loaded?.companyId === "number" ? loaded.companyId : null);
  const [companies, setCompanies] = React.useState<Option[]>([]);
  const [isNdp, setNdp] = React.useState(loaded?.isNdp === true);
  const [notes, setNotes] = React.useState(typeof loaded?.notes === "string" ? loaded.notes : "");
  const [showNotes, setShowNotes] = React.useState(notes !== "");
  const [existing, setExisting] = React.useState<Option[]>([]);
  const { saving, serverError, clearError, save } = usePopupSave({ resource: "brands", edit, onCreated, onOpenChange });
  const mounted = React.useRef(true);

  React.useEffect(() => {
    mounted.current = true;
    void Promise.all([referenceOptionsAction("brands"), resourceFormSpecAction("brands")])
      .then(([rows, spec]) => {
        if (!mounted.current) return;
        setExisting(rows);
        if (spec.ok) setCompanies(spec.options.companyId ?? []);
      })
      .catch(() => undefined);
    return () => {
      mounted.current = false;
    };
  }, []);

  const tidy = tidyName(name, storedName);
  const duplicate = tidy === "" ? undefined : existing.find((option) => option.value !== edit?.id && option.label.toLowerCase() === tidy.toLowerCase());

  const problems: Problem[] = [];
  if (tidy === "") problems.push({ text: "Give it a name.", blocking: true });
  if (duplicate) {
    problems.push({
      text: `A brand named “${duplicate.label}” is already in your collection.`,
      blocking: true,
      ...(onCreated && !edit ? { action: { label: "Use it", onClick: () => { onCreated(duplicate); onOpenChange(false); } } } : {}),
    });
  }
  if (serverError) problems.push({ text: serverError, blocking: false, notice: true });

  function submit() {
    if (tidy === "" || saving) return;
    const shown = { name: tidy, companyId: companyId === null ? null : String(companyId), isNdp, notes: notes.trim() };
    if (edit) {
      void save(editFormData(edit.initial.values, shown));
      return;
    }
    const form = new FormData();
    form.set("name", tidy);
    if (companyId !== null) form.set("companyId", String(companyId));
    if (isNdp) form.set("isNdp", "on");
    if (notes.trim() !== "") form.set("notes", notes.trim());
    void save(form);
  }

  return (
    <PopupShell
      title={edit ? "Edit brand" : "Add brand"}
      description={edit ? "Changes apply everywhere this is linked." : "Saved to your collection, and chosen here when you are done."}
      open
      onOpenChange={onOpenChange}
      problems={problems}
      saveLabel={edit ? "Save changes" : "Save brand"}
      saving={saving}
      onSave={submit}
      footerLeft={
        edit ? (
          <button type="button" onClick={edit.onAllFields} className="shrink-0 text-sm underline underline-offset-2">
            All fields
          </button>
        ) : null
      }
    >
      <Row label="Name" htmlFor={`${id}-name`}>
        <Input
          id={`${id}-name`}
          value={name}
          autoFocus
          onChange={(event) => {
            setName(event.target.value);
            clearError();
          }}
          onBlur={() => setName(tidyName(name, storedName))}
        />
      </Row>
      <Row label="Company">
        <span id={`${id}-company-label`} className="sr-only">
          Company
        </span>
        <ReferenceCombobox
          id={`${id}-company`}
          labelledBy={`${id}-company-label`}
          resource="companies"
          options={companies}
          value={companyId}
          onChange={(value) => {
            setCompanyId(value);
            clearError();
          }}
          onOptionCreated={(option) => setCompanies((prev) => [...prev, option])}
          placeholder="Search or add a company"
        />
      </Row>
      <Row label="Producer">
        <PopupChip label="Non-distiller producer" on={isNdp} onToggle={() => setNdp(!isNdp)} />
        <p className="mt-1.5 text-xs text-muted-foreground">
          {isNdp ? "Sources its whiskey rather than distilling it." : "Distils its own whiskey, or leave this off if you are not sure."}
        </p>
      </Row>
      <Row label="More">
        {showNotes ? (
          <Textarea aria-label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
        ) : (
          <button type="button" onClick={() => setShowNotes(true)} className="text-sm underline underline-offset-2">
            Notes
          </button>
        )}
      </Row>
    </PopupShell>
  );
}
