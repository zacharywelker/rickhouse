"use client";

import * as React from "react";
import { MapLinkImport } from "./map-link-import";
import { useMapLinkImport } from "./use-map-link-import";
import { referenceOptionsAction, resourceFormSpecAction } from "@/app/(app)/admin/actions";
import { ReferenceCombobox } from "@/components/admin/reference-combobox";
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
  /** Editing an existing company instead of adding one. */
  edit?: PopupEdit | undefined;
};

type MoreKey = "place" | "website" | "notes";

/**
 * Add or edit a company: a name and who owns it. Where it is, its website and notes sit under More. A company cannot
 * be its own parent (it is not offered); a longer loop is refused by the server and shown as a notice.
 */
export function CompanyDialog(props: Props) {
  return props.open ? <CompanyDialogBody {...props} /> : null;
}

const str = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

function CompanyDialogBody({ onOpenChange, initialName, onCreated, edit }: Props) {
  // Unique per popup: a company popup can open inside another one (the parent picker's Add details).
  const id = React.useId();
  const loaded = edit?.initial.values;
  const storedName = typeof loaded?.name === "string" ? loaded.name : null;
  const [name, setName] = React.useState(storedName ?? initialName);
  const [parentId, setParentId] = React.useState<number | null>(typeof loaded?.parentId === "number" ? loaded.parentId : null);
  const [parents, setParents] = React.useState<Option[]>([]);
  const [place, setPlace] = React.useState<PlaceValue>({ city: str(loaded?.city), state: str(loaded?.state), country: str(loaded?.country) });
  const [website, setWebsite] = React.useState(str(loaded?.website));
  const [notes, setNotes] = React.useState(str(loaded?.notes));
  // An edit opens the sections that already hold something.
  const [more, setMore] = React.useState<ReadonlySet<MoreKey>>(
    () =>
      new Set<MoreKey>([
        ...(place.city !== "" || place.state !== "" || place.country !== "" ? (["place"] as const) : []),
        ...(website !== "" ? (["website"] as const) : []),
        ...(notes !== "" ? (["notes"] as const) : []),
      ]),
  );
  const [existing, setExisting] = React.useState<Option[]>([]);
  const { saving, serverError, clearError, save } = usePopupSave({ resource: "companies", edit, onCreated, onOpenChange });
  const mounted = React.useRef(true);
  const self = React.useMemo(() => (edit ? new Set([edit.id]) : undefined), [edit]);

  React.useEffect(() => {
    mounted.current = true;
    void Promise.all([referenceOptionsAction("companies"), resourceFormSpecAction("companies")])
      .then(([rows, spec]) => {
        if (!mounted.current) return;
        setExisting(rows);
        if (spec.ok) setParents(spec.options.parentId ?? []);
      })
      .catch(() => undefined);
    return () => {
      mounted.current = false;
    };
  }, []);

  const mapImport = useMapLinkImport({
    resource: "companies", id: edit?.id ?? null, current: { name, ...place },
    clearSaveError: clearError,
    onApply: (next, updated) => {
      const { name: nextName, ...nextPlace } = next;
      setName(nextName);
      setPlace(nextPlace);
      if (updated.some((field) => field !== "name")) setMore((current) => new Set([...current, "place"]));
    },
  });
  const tidy = tidyName(name, storedName);
  const duplicate = tidy === "" ? undefined : existing.find((option) => option.value !== edit?.id && option.label.toLowerCase() === tidy.toLowerCase());

  const problems: Problem[] = [];
  if (tidy === "") problems.push({ text: "Give it a name.", blocking: true });
  if (duplicate) {
    problems.push({
      text: `A company named “${duplicate.label}” is already in your collection.`,
      blocking: true,
      ...(onCreated && !edit ? { action: { label: "Use it", onClick: () => { onCreated(duplicate); onOpenChange(false); } } } : {}),
    });
  }
  if (serverError) problems.push({ text: serverError, blocking: false, notice: true });

  function submit() {
    if (tidy === "" || saving) return;
    const shown = {
      name: tidy,
      parentId: parentId === null ? null : String(parentId),
      city: place.city.trim(),
      state: place.state.trim(),
      country: place.country.trim(),
      website: website.trim(),
      notes: notes.trim(),
    };
    if (edit) {
      void save(mapImport.addPreview(editFormData(edit.initial.values, shown)));
      return;
    }
    const form = new FormData();
    for (const [key, value] of Object.entries(shown)) if (value !== null && value !== "") form.set(key, value);
    void save(mapImport.addPreview(form));
  }

  const links = (["place", "website", "notes"] as const).filter((key) => !more.has(key));
  const reveal = (key: MoreKey) => setMore((prev) => new Set(prev).add(key));

  return (
    <PopupShell
      title={edit ? "Edit company" : "Add company"}
      description={edit ? "Changes apply everywhere this is linked." : "Saved to your collection, and chosen here when you are done."}
      open
      onOpenChange={onOpenChange}
      problems={problems}
      saveLabel={edit ? "Save changes" : "Save company"}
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
      <Row label="Parent company">
        <span id={`${id}-parent-label`} className="sr-only">
          Parent company
        </span>
        <ReferenceCombobox
          id={`${id}-parent`}
          labelledBy={`${id}-parent-label`}
          resource="companies"
          options={parents}
          value={parentId}
          onChange={(value) => {
            setParentId(value);
            clearError();
          }}
          onOptionCreated={(option) => setParents((prev) => [...prev, option])}
          {...(self ? { excludeIds: self } : {})}
          placeholder="Search or add a company"
        />
      </Row>
      {more.has("place") ? (
        <Row label="Place">
          <PlaceFields value={place} onChange={(next) => { mapImport.placeChanged(next); setPlace(next); }} />
        </Row>
      ) : null}
      <MapLinkImport control={mapImport} saving={saving} />
      {more.has("website") ? (
        <Row label="Website">
          <Input aria-label="Website" value={website} placeholder="https://" onChange={(event) => setWebsite(event.target.value)} />
        </Row>
      ) : null}
      {more.has("notes") ? (
        <Row label="Notes">
          <Textarea aria-label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Row>
      ) : null}
      {links.length > 0 ? (
        <Row label="More">
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1.5 text-sm">
            {links.map((key) => (
              <button key={key} type="button" onClick={() => reveal(key)} className="underline underline-offset-2">
                {key === "place" ? "Place" : key === "website" ? "Website" : "Notes"}
              </button>
            ))}
          </div>
        </Row>
      ) : null}
    </PopupShell>
  );
}
