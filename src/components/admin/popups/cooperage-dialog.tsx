"use client";

import * as React from "react";
import { MapLinkImport } from "./map-link-import";
import { useMapLinkImport } from "./use-map-link-import";
import { referenceOptionsAction } from "@/app/(app)/admin/actions";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { editFormData } from "@/lib/admin/popup-edit";
import { tidyName, type Problem } from "@/lib/admin/popup-problems";
import type { Option } from "@/lib/admin/types";
import { PlaceFields, type PlaceValue } from "./place-fields";
import { PopupRow as Row, PopupShell, type PopupEdit } from "./popup-shell";
import { usePopupSave } from "./use-popup-save";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  /** Adding from a picker: what to do with the new row. */
  onCreated?: ((option: Option) => void) | undefined;
  /** Editing an existing cooperage instead of adding one. */
  edit?: PopupEdit | undefined;
};

/** Add or edit a cooperage: a name, and under More where it is and notes. */
export function CooperageDialog(props: Props) {
  return props.open ? <CooperageDialogBody {...props} /> : null;
}

function CooperageDialogBody({ onOpenChange, initialName, onCreated, edit }: Props) {
  const loaded = edit?.initial.values;
  const storedName = typeof loaded?.name === "string" ? loaded.name : null;
  const [name, setName] = React.useState(storedName ?? initialName);
  const text = (key: string) => (typeof loaded?.[key] === "string" ? (loaded[key] as string) : "");
  const [notes, setNotes] = React.useState(text("notes"));
  const [showNotes, setShowNotes] = React.useState(notes !== "");
  const [place, setPlace] = React.useState<PlaceValue>({ city: text("city"), state: text("state"), country: text("country") });
  const [showPlace, setShowPlace] = React.useState(place.city !== "" || place.state !== "" || place.country !== "");
  const [existing, setExisting] = React.useState<Option[]>([]);
  const { saving, serverError, clearError, save } = usePopupSave({ resource: "cooperages", edit, onCreated, onOpenChange });
  const mounted = React.useRef(true);

  React.useEffect(() => {
    mounted.current = true;
    void referenceOptionsAction("cooperages")
      .then((rows) => mounted.current && setExisting(rows))
      .catch(() => undefined);
    return () => {
      mounted.current = false;
    };
  }, []);

  const mapImport = useMapLinkImport({
    resource: "cooperages", id: edit?.id ?? null, current: { name, ...place },
    clearSaveError: clearError,
    onApply: (next) => {
      const { name: nextName, ...nextPlace } = next;
      setName(nextName);
      setPlace(nextPlace);
    },
  });
  const tidy = tidyName(name, storedName);
  const duplicate = tidy === "" ? undefined : existing.find((option) => option.value !== edit?.id && option.label.toLowerCase() === tidy.toLowerCase());

  const problems: Problem[] = [];
  if (tidy === "") problems.push({ text: "Give it a name.", blocking: true });
  if (duplicate) {
    problems.push({
      text: `A cooperage named “${duplicate.label}” is already in your collection.`,
      blocking: true,
      ...(onCreated && !edit ? { action: { label: "Use it", onClick: () => { onCreated(duplicate); onOpenChange(false); } } } : {}),
    });
  }
  if (serverError) problems.push({ text: serverError, blocking: false, notice: true });

  function submit() {
    if (tidy === "" || saving) return;
    const shownPlace = { city: place.city.trim(), state: place.state.trim(), country: place.country.trim() };
    if (edit) {
      void save(mapImport.addPreview(editFormData(edit.initial.values, { name: tidy, ...shownPlace, notes: notes.trim() })));
      return;
    }
    const form = new FormData();
    form.set("name", tidy);
    for (const [key, value] of Object.entries(shownPlace)) if (value !== "") form.set(key, value);
    if (notes.trim() !== "") form.set("notes", notes.trim());
    void save(mapImport.addPreview(form));
  }

  return (
    <PopupShell
      title={edit ? "Edit cooperage" : "Add cooperage"}
      description={edit ? "Changes apply everywhere this is linked." : "Saved to your collection, and chosen here when you are done."}
      open
      onOpenChange={onOpenChange}
      problems={problems}
      saveLabel={edit ? "Save changes" : "Save cooperage"}
      saving={saving}
      saveDisabled={mapImport.pending}
      onSave={submit}
      footerLeft={
        edit ? (
          <button type="button" onClick={edit.onAllFields} className="shrink-0 text-sm underline underline-offset-2">
            All fields
          </button>
        ) : null
      }
    >
      <Row label="Name" htmlFor="cooperage-name">
        <Input
          id="cooperage-name"
          value={name}
          autoFocus
          placeholder="Independent Stave Company"
          onChange={(event) => {
            setName(event.target.value);
            clearError();
          }}
          onBlur={() => setName(tidyName(name, storedName))}
        />
      </Row>
      {showPlace ? (
        <Row label="Place">
          <div role="group" aria-label="Place" className="grid gap-2">
            <PlaceFields value={place} onChange={(next) => { mapImport.placeChanged(next); setPlace(next); clearError(); }} />
            <MapLinkImport control={mapImport} saving={saving} />
          </div>
        </Row>
      ) : null}
      {showNotes ? (
        <Row label="Notes">
          <Textarea
            aria-label="Notes"
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
              clearError();
            }}
          />
        </Row>
      ) : null}
      {!showPlace || !showNotes ? (
        <Row label="More">
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1.5 text-sm">
            {showPlace ? null : (
              <button type="button" onClick={() => setShowPlace(true)} className="underline underline-offset-2">
                Place
              </button>
            )}
            {showNotes ? null : (
              <button type="button" onClick={() => setShowNotes(true)} className="underline underline-offset-2">
                Notes
              </button>
            )}
          </div>
        </Row>
      ) : null}
    </PopupShell>
  );
}
