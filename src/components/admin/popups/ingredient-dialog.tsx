"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { INGREDIENT_KINDS, type IngredientKind } from "@/db/schema";
import { editFormData } from "@/lib/admin/popup-edit";
import type { Problem } from "@/lib/admin/popup-problems";
import { FAMILIES, INGREDIENT_KIND_LABELS, isIngredientKind } from "@/lib/expressions/ingredient-rules";
import { PopupChip, PopupRow as Row, PopupShell, type PopupEdit } from "./popup-shell";
import { usePopupSave } from "./use-popup-save";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  /** Editing an existing ingredient instead of adding one. */
  edit?: PopupEdit | undefined;
};

const familyLabel = (family: string) => family[0]!.toUpperCase() + family.slice(1);

/**
 * Add or edit an ingredient: a name, its kind, and for a distillate its family. The kind is chosen once and is fixed after
 * that (the server ignores a change). A distillate that labels use keeps its family, because a label's category decides
 * which families it accepts. A built-in or fixed row never reaches this popup: the dialog shows why it cannot be edited.
 * The name is kept as typed: the server's clash and built-in-name checks compare exact names.
 */
export function IngredientDialog(props: Props) {
  return props.open ? <IngredientDialogBody {...props} /> : null;
}

function IngredientDialogBody({ onOpenChange, initialName, edit }: Props) {
  const id = React.useId();
  const loaded = edit?.initial.values;
  const storedKind: IngredientKind | null = isIngredientKind(loaded?.kind) ? loaded.kind : null;
  const [name, setName] = React.useState(typeof loaded?.name === "string" ? loaded.name : initialName);
  const [kind, setKind] = React.useState<IngredientKind | null>(storedKind);
  const [family, setFamily] = React.useState(typeof loaded?.family === "string" ? loaded.family : "");
  const { saving, serverError, clearError, save } = usePopupSave({ resource: "ingredients", edit, onOpenChange });
  const usedBy = typeof edit?.initial.cells.uses === "number" ? edit.initial.cells.uses : 0;
  const familyLocked = edit !== undefined && usedBy > 0;

  const trimmed = name.trim();
  const problems: Problem[] = [];
  if (trimmed === "") problems.push({ text: "Give it a name.", blocking: true });
  if (kind === null) problems.push({ text: "Pick a kind.", blocking: true });
  else if (kind === "distillate" && !(FAMILIES as readonly string[]).includes(family)) problems.push({ text: "Choose a family.", blocking: true });
  if (serverError) problems.push({ text: serverError, blocking: false, notice: true });

  function submit() {
    if (trimmed === "" || kind === null || saving) return;
    const shownFamily = kind === "distillate" ? family : "";
    if (edit) {
      void save(editFormData(edit.initial.values, { name: trimmed, kind, family: shownFamily }));
      return;
    }
    const form = new FormData();
    form.set("name", trimmed);
    form.set("kind", kind);
    if (shownFamily !== "") form.set("family", shownFamily);
    void save(form);
  }

  return (
    <PopupShell
      title={edit ? "Edit ingredient" : "Add ingredient"}
      description={edit ? "Changes apply everywhere this is linked." : "A name you add here is suggested in every label form for its kind."}
      open
      onOpenChange={onOpenChange}
      problems={problems}
      saveLabel={edit ? "Save changes" : "Save ingredient"}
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
        />
      </Row>
      <Row label="Kind">
        {edit ? (
          <p className="pt-1.5 text-sm">
            <span>{storedKind ? INGREDIENT_KIND_LABELS[storedKind] : "Unknown"}</span>
            <span className="ml-2 text-xs text-muted-foreground">Fixed once the ingredient exists.</span>
          </p>
        ) : (
          <div role="group" aria-label="Kind" className="flex flex-wrap gap-1.5">
            {INGREDIENT_KINDS.map((option) => (
              <PopupChip
                key={option}
                label={INGREDIENT_KIND_LABELS[option]}
                on={kind === option}
                onToggle={() => {
                  setKind(option);
                  clearError();
                }}
              />
            ))}
          </div>
        )}
      </Row>
      {kind === "distillate" ? (
        <Row label="Family">
          <div role="group" aria-label="Family" className="flex flex-wrap gap-1.5">
            {FAMILIES.map((option) => (
              <PopupChip
                key={option}
                label={familyLabel(option)}
                on={family === option}
                disabled={familyLocked}
                onToggle={() => {
                  setFamily(option);
                  clearError();
                }}
              />
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {familyLocked
              ? `${usedBy} label${usedBy === 1 ? " uses" : "s use"} this ingredient, so its family can't change.`
              : "Calvados takes apple or pear; Cognac and Armagnac take grape."}
          </p>
        </Row>
      ) : null}
    </PopupShell>
  );
}
