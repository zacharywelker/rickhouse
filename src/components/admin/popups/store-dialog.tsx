"use client";

import * as React from "react";
import { MapLinkImport } from "./map-link-import";
import { useMapLinkImport } from "./use-map-link-import";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { editFormData } from "@/lib/admin/popup-edit";
import { tidyName, type Problem } from "@/lib/admin/popup-problems";
import type { Option } from "@/lib/admin/types";
import { PlaceFields, type PlaceValue } from "./place-fields";
import { PopupChip, PopupRow as Row, PopupShell, type PopupEdit } from "./popup-shell";
import { usePopupSave } from "./use-popup-save";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  /** Adding from a picker: what to do with the new row. */
  onCreated?: ((option: Option) => void) | undefined;
  /** Editing an existing store instead of adding one. */
  edit?: PopupEdit | undefined;
};

const str = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/**
 * Add or edit a store: a name, where it is (or Online), and its website. A store is told apart by name and place, so two
 * branches can share a name; the server refuses a true repeat and the popup shows its message. Switching Online on
 * hides the place but does not erase a stored one.
 */
export function StoreDialog(props: Props) {
  return props.open ? <StoreDialogBody {...props} /> : null;
}

function StoreDialogBody({ onOpenChange, initialName, onCreated, edit }: Props) {
  const id = React.useId();
  const loaded = edit?.initial.values;
  const storedName = typeof loaded?.name === "string" ? loaded.name : null;
  const [name, setName] = React.useState(storedName ?? initialName);
  const [online, setOnline] = React.useState(loaded?.isOnline === true);
  const [place, setPlace] = React.useState<PlaceValue>({ city: str(loaded?.city), state: str(loaded?.state), country: str(loaded?.country) });
  const [url, setUrl] = React.useState(str(loaded?.url));
  const [notes, setNotes] = React.useState(str(loaded?.notes));
  const [showNotes, setShowNotes] = React.useState(notes !== "");
  const { saving, serverError, clearError, save } = usePopupSave({ resource: "stores", edit, onCreated, onOpenChange });

  const mapImport = useMapLinkImport({
    resource: "stores", id: edit?.id ?? null, current: { name, ...place }, online,
    clearSaveError: clearError,
    onApply: (next) => {
      const { name: nextName, ...nextPlace } = next;
      setName(nextName);
      setPlace(nextPlace);
    },
  });
  const tidy = tidyName(name, storedName);

  const problems: Problem[] = [];
  if (tidy === "") problems.push({ text: "Give it a name.", blocking: true });
  if (serverError) problems.push({ text: serverError, blocking: false, notice: true });

  function submit() {
    if (tidy === "" || saving) return;
    // A stored place is carried while Online hides it; a new online store has none to send.
    const keepPlace = edit !== undefined || !online;
    const shown = {
      name: tidy,
      city: keepPlace ? place.city.trim() : "",
      state: keepPlace ? place.state.trim() : "",
      country: keepPlace ? place.country.trim() : "",
      isOnline: online,
      url: url.trim(),
      notes: notes.trim(),
    };
    if (edit) {
      void save(mapImport.addPreview(editFormData(edit.initial.values, shown)));
      return;
    }
    const form = new FormData();
    for (const [key, value] of Object.entries(shown)) {
      if (value === true) form.set(key, "on");
      else if (typeof value === "string" && value !== "") form.set(key, value);
    }
    void save(mapImport.addPreview(form));
  }

  return (
    <PopupShell
      title={edit ? "Edit store" : "Add store"}
      description={edit ? "Changes apply everywhere this is linked." : "Saved to your collection, and chosen here when you are done."}
      open
      onOpenChange={onOpenChange}
      problems={problems}
      saveLabel={edit ? "Save changes" : "Save store"}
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
      <Row label="Where">
        <div role="group" aria-label="Place" className="flex flex-col gap-2">
          <div>
            <PopupChip label="Online" on={online} onToggle={() => { if (!online) mapImport.removePin(); setOnline(!online); clearError(); }} />
          </div>
          {online ? null : <PlaceFields value={place} onChange={(next) => { mapImport.placeChanged(next); setPlace(next); clearError(); }} />}
          <MapLinkImport control={mapImport} saving={saving} />
        </div>
      </Row>
      <Row label="Website">
        <Input aria-label="Website" value={url} placeholder="https://" onChange={(event) => setUrl(event.target.value)} />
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
