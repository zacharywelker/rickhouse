"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import type { CatalogLabel } from "@/lib/expressions/catalog";
import { ChosenLabel } from "./chosen-label";
import { DELETE_BUTTON, ZONE_BUTTON } from "./styles";
import { ZoneHead } from "./zone-head";

/**
 * The label zone of the edit sheet: its heading and button (Edit label details, Collapse label, or Save and collapse label when the
 * open label has unsaved edits), the collapsed summary or the open `fields`, and the one photo `slot` beside them. The slot stays in
 * the same place whether the label is open or not: moving it would remount it and drop the photos' previews.
 */
export function EditLabelZone({
  label,
  open,
  dirty,
  edited,
  busy,
  onEdit,
  onCollapse,
  onSaveAndCollapse,
  fields,
  slot,
  slotFrame,
  pinnedOpen = false,
  onDelete,
  bar,
  movingTo = false,
}: {
  label: CatalogLabel;
  open: boolean;
  /** The open label's details differ from when it was opened. */
  dirty: boolean;
  /** The label's details or photos have unsaved changes: the "Edited" mark. */
  edited: boolean;
  busy: boolean;
  onEdit: () => void;
  onCollapse: () => void;
  onSaveAndCollapse: () => void;
  fields: React.ReactNode;
  slot: React.ReactNode;
  slotFrame: { hex: string; dark: boolean };
  /** The label's own page: always open, so there is no collapse button. */
  pinnedOpen?: boolean;
  onDelete: () => void;
  /** The delete confirmation, under the header. */
  bar?: React.ReactNode;
  /** A bottle is being moved to this label: it is only read here, so there are no edit or delete buttons. */
  movingTo?: boolean;
}) {
  const n = label.bottles;
  return (
    <>
      <ZoneHead
        first
        title="The Label"
        edited={edited}
        scope={movingTo ? `The label this bottle is moving to. It has ${n} ${n === 1 ? "bottle" : "bottles"}.` : `Shared by ${n} ${n === 1 ? "bottle. A change here reaches it." : "bottles. A change here reaches all of them."}`}
      >
        {movingTo ? null : <button type="button" className={DELETE_BUTTON} onClick={onDelete}>Delete label</button>}
        {pinnedOpen || movingTo ? null : !open ? (
          <button type="button" className={ZONE_BUTTON} onClick={onEdit}>Edit label details</button>
        ) : dirty ? (
          <button type="button" className={ZONE_BUTTON} disabled={busy} onClick={onSaveAndCollapse}>
            {busy ? <Loader2 className="mr-1 size-3 animate-spin" /> : null}Save and collapse label
          </button>
        ) : (
          <button type="button" className={ZONE_BUTTON} onClick={onCollapse}>Collapse label</button>
        )}
      </ZoneHead>
      {bar}
      <LabelZoneBody slot={slot} slotFrame={slotFrame}>
        {open ? fields : <ChosenLabel sheet label={label} editing={false} summaryOnly />}
      </LabelZoneBody>
    </>
  );
}

/** The label zone's body: the label's rows on the left, the one photo slot in the right-hand column (shared by the edit and add sheets). */
export function LabelZoneBody({ slot, slotFrame, children }: { slot: React.ReactNode; slotFrame: { hex: string; dark: boolean }; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col sm:flex-row sm:gap-3.5">
      <div className="flex min-w-0 flex-1 flex-col gap-6">{children}</div>
      <div
        className="shrink-0 border-t-2 border-section-rule pt-[14px] sm:w-[100px]"
        style={{ "--photo-frame": slotFrame.hex, "--photo-ink": slotFrame.dark ? "#ffffff" : "#171717" } as React.CSSProperties}
      >
        {slot}
      </div>
    </div>
  );
}
