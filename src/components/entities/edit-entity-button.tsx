"use client";

import { useEffect, useState, type JSX } from "react";
import { adminEditSpecAction, saveEntityEditAction } from "@/app/(app)/admin/actions";
import { DistilleryDialog } from "@/components/admin/popups/distillery-dialog";
import { MashbillDialog } from "@/components/admin/popups/mashbill-dialog";
import { FinishDialog } from "@/components/admin/popups/finish-dialog";
import type { PopupEdit } from "@/components/admin/popups/popup-shell";
import { ResourceForm } from "@/components/admin/resource-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ResourceFormSpec } from "@/lib/admin/types";

/** These have a data-sheet popup that edits them; every other resource goes straight to the generic form. */
const POPUP_RESOURCES: readonly string[] = ["distilleries", "mashbills", "finishes"];

type Mode = "closed" | "popup" | "generic";

export function EditEntityButton({ resource, id }: { resource: string; id: number }): JSX.Element {
  const [mode, setMode] = useState<Mode>("closed");
  const close = () => setMode("closed");

  return (
    <>
      <Button variant="outline" onClick={() => setMode(POPUP_RESOURCES.includes(resource) ? "popup" : "generic")}>
        Edit
      </Button>
      {mode === "popup" ? (
        <EditPopup resource={resource} id={id} onClose={close} onAllFields={() => setMode("generic")} />
      ) : null}
      {mode === "generic" ? (
        <Dialog open onOpenChange={(open) => !open && close()}>
          <EditDialog resource={resource} id={id} onSaved={close} />
        </Dialog>
      ) : null}
    </>
  );
}

/** The row and form data for one edit, loaded when the dialog mounts so neither a previous spec nor form state is reused. */
function useEditSpec(resource: string, id: number): ResourceFormSpec | null {
  const [spec, setSpec] = useState<ResourceFormSpec | null>(null);

  useEffect(() => {
    let active = true;
    adminEditSpecAction(resource, id).then(
      (result) => { if (active) setSpec(result); },
      () => { if (active) setSpec({ ok: false, error: "Could not load this item. Try opening it again." }); },
    );
    return () => { active = false; };
  }, [resource, id]);

  return spec;
}

/** What to show in place of a form: loading, an error, or why the row cannot be edited. Null when a row is ready. */
function EditNotice({ spec }: { spec: ResourceFormSpec | null }): JSX.Element | null {
  if (spec === null) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (!spec.ok) return <p role="alert" className="p-6 text-sm text-destructive">{spec.error}</p>;
  if (spec.row?.locked) return <p className="p-6 text-sm text-muted-foreground">{spec.row.locked.reason}</p>;
  return null;
}

function EditPopup({ resource, id, onClose, onAllFields }: { resource: string; id: number; onClose: () => void; onAllFields: () => void }) {
  const spec = useEditSpec(resource, id);
  const notice = EditNotice({ spec });
  if (notice || !spec?.ok || !spec.row) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit</DialogTitle>
            <DialogDescription>Changes apply everywhere this is linked.</DialogDescription>
          </DialogHeader>
          {notice}
        </DialogContent>
      </Dialog>
    );
  }

  const edit: PopupEdit = { id, initial: spec.row, onSaved: onClose, onAllFields };
  const common = { open: true, onOpenChange: (open: boolean) => !open && onClose(), edit };
  if (resource === "distilleries") return <DistilleryDialog {...common} initialName="" />;
  if (resource === "mashbills") return <MashbillDialog {...common} category={null} />;
  return <FinishDialog {...common} initialName="" noun={spec.singular.toLowerCase()} />;
}

function EditDialog({ resource, id, onSaved }: { resource: string; id: number; onSaved: () => void }) {
  const spec = useEditSpec(resource, id);
  const notice = EditNotice({ spec });

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{spec?.ok ? `Edit ${spec.singular.toLowerCase()}` : "Edit"}</DialogTitle>
        <DialogDescription>Changes apply everywhere this is linked.</DialogDescription>
      </DialogHeader>
      {notice ?? (spec?.ok && spec.row ? (
        <ResourceForm
          resourceKey={resource}
          singular={spec.singular}
          fields={spec.fields}
          options={spec.options}
          row={spec.row}
          action={saveEntityEditAction.bind(null, resource, id)}
          onSaved={onSaved}
        />
      ) : null)}
    </DialogContent>
  );
}
