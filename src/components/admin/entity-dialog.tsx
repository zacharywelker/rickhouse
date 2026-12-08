"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  adminEditSpecAction,
  createdOptionAction,
  resourceFormSpecAction,
  saveEntityEditAction,
} from "@/app/(app)/admin/actions";
import { DETAILED_RESOURCES, type AdminRow, type Option, type ResourceFormSpec } from "@/lib/admin/types";
import type { CategoryKind } from "@/lib/expressions/rules";
import { BrandDialog } from "./popups/brand-dialog";
import { CompanyDialog } from "./popups/company-dialog";
import { CooperageDialog } from "./popups/cooperage-dialog";
import { IngredientDialog } from "./popups/ingredient-dialog";
import { StoreDialog } from "./popups/store-dialog";
import { DistilleryDialog } from "./popups/distillery-dialog";
import { FinishDialog } from "./popups/finish-dialog";
import { MashbillDialog } from "./popups/mashbill-dialog";
import type { PopupEdit } from "./popups/popup-shell";
import { ResourceForm } from "./resource-form";

/** Resources with a data-sheet popup. Everything else (categories, tags) keeps the generic form. */
const POPUP_RESOURCES: ReadonlySet<string> = new Set(["distilleries", "mashbills", "finishes", "cooperages", "companies", "brands", "stores", "ingredients"]);

export function hasPopup(resource: string): boolean {
  return POPUP_RESOURCES.has(resource);
}

const isDetailed = (resource: string) => (DETAILED_RESOURCES as readonly string[]).includes(resource);

export type EntityDialogProps = {
  resource: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Add: what was typed in a picker, used as the new row's name. */
  initialName?: string;
  defaultCountry?: string;
  defaultCompanyId?: number;
  /** What a finish is called here: "finish", or "cask type" for the spirits that call it that. */
  noun?: string;
  /** The label's spirit; the distillery popup uses it to pick its identifier (DSP, NOM or Scotch region). */
  kind?: CategoryKind;
  /** "bourbon" or "rye" when the label is one; the mashbill popup warns when a recipe does not fit. */
  category?: string;
  /** A picker's callback: the new row, or the refreshed row after an edit, as the option to choose. */
  onCreated?: (option: Option) => void;
  /** Editing this row. Without `row` the dialog loads it. */
  recordId?: number;
  row?: AdminRow;
  /** Only on an entity page: a rename that changes the slug moves the page to its new URL. */
  follow?: boolean;
  /** An edit was saved. */
  onSaved?: () => void;
};

/**
 * The one dialog every add and edit entry point opens (the list's Add and pencil, an entity page's Edit, a picker's
 * "Add details…", the label form's pencil). A resource with a data-sheet popup gets it; the rest get the generic form.
 * "All fields" in a popup swaps to the generic form for the same row.
 */
export function EntityDialog(props: EntityDialogProps) {
  return props.open ? <EntityDialogBody {...props} /> : null;
}

function EntityDialogBody(props: EntityDialogProps) {
  const { resource, onOpenChange, recordId, row, follow = false, onCreated, onSaved } = props;
  const editing = recordId !== undefined;
  const [mode, setMode] = React.useState<"popup" | "generic">(hasPopup(resource) ? "popup" : "generic");
  const [spec, setSpec] = React.useState<ResourceFormSpec | null>(null);

  // The form's fields and options are needed for the generic form, and an edit needs its row unless the caller gave it.
  const needsSpec = mode === "generic" || (editing && row === undefined);
  React.useEffect(() => {
    if (!needsSpec) return;
    let current = true;
    const load = recordId !== undefined ? adminEditSpecAction(resource, recordId) : resourceFormSpecAction(resource);
    load.then(
      (next) => current && setSpec(next),
      () => current && setSpec({ ok: false, error: "Could not load this. Try opening it again." }),
    );
    return () => {
      current = false;
    };
  }, [needsSpec, resource, recordId]);

  /** After a saved edit or add from a form: close, and hand a picker the row as an option. */
  const finish = React.useCallback(
    (createdId?: number) => {
      onOpenChange(false);
      if (editing) onSaved?.();
      const id = editing ? recordId : createdId;
      if (id === undefined || !onCreated || !isDetailed(resource)) return;
      void createdOptionAction(resource, id).then((result) => {
        if (result.ok) onCreated(result.option);
      });
    },
    [onOpenChange, editing, recordId, onSaved, onCreated, resource],
  );

  const editRow: AdminRow | undefined = row ?? (spec?.ok ? spec.row : undefined);

  // A locked row has no form, whichever way it was opened.
  if (editing && editRow?.locked) return <Notice title="Edit" text={editRow.locked.reason} onOpenChange={onOpenChange} />;

  if (mode === "popup") {
    if (editing && editRow === undefined) {
      return spec === null ? <Notice title="Edit" loading onOpenChange={onOpenChange} /> : <Notice title="Edit" text={spec.ok ? "That item could not be found." : spec.error} error onOpenChange={onOpenChange} />;
    }
    const edit: PopupEdit | undefined =
      recordId !== undefined && editRow ? { id: recordId, initial: editRow, follow, onSaved: () => finish(), onAllFields: () => setMode("generic") } : undefined;
    return <Popup {...props} edit={edit} />;
  }

  // The generic form.
  const singular = spec?.ok ? spec.singular : resource === "companies" ? "Company" : "New";
  const hasName = !editing && resource !== "mashbills" && (props.initialName ?? "").trim() !== "";
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${singular.toLowerCase()}` : `Add ${singular.toLowerCase()}`}</DialogTitle>
          <DialogDescription>
            {editing ? "Changes apply everywhere this is linked." : "Saved straight to your collection, and chosen here when you are done."}
          </DialogDescription>
        </DialogHeader>
        {spec === null ? (
          <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        ) : !spec.ok ? (
          <p role="alert" className="p-6 text-sm text-destructive">
            {spec.error}
          </p>
        ) : (
          <ResourceForm
            resourceKey={resource}
            singular={spec.singular}
            fields={spec.fields}
            options={spec.options}
            row={spec.row ?? null}
            {...(recordId !== undefined && follow ? { action: saveEntityEditAction.bind(null, resource, recordId) } : {})}
            onSaved={finish}
            initialValues={
              editing
                ? undefined
                : {
                    ...(hasName ? { name: (props.initialName ?? "").trim() } : {}),
                    ...(props.defaultCountry ? { country: props.defaultCountry } : {}),
                    ...(resource === "distilleries" && spec.options.companyId?.some((option) => option.value === props.defaultCompanyId)
                      ? { companyId: String(props.defaultCompanyId) }
                      : {}),
                  }
            }
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The popup for a resource, in add mode (with the picker's context) or edit mode (`edit`). */
function Popup(props: EntityDialogProps & { edit: PopupEdit | undefined }) {
  const { resource, open, onOpenChange, edit, onCreated } = props;
  const common = { open, onOpenChange, ...(edit ? { edit } : {}), ...(onCreated ? { onCreated } : {}) };
  const name = props.initialName ?? "";
  switch (resource) {
    case "distilleries":
      return (
        <DistilleryDialog
          {...common}
          initialName={name}
          {...(props.defaultCountry ? { defaultCountry: props.defaultCountry } : {})}
          {...(props.kind ? { kind: props.kind } : {})}
          {...(props.defaultCompanyId !== undefined ? { defaultCompanyId: props.defaultCompanyId } : {})}
        />
      );
    case "mashbills":
      return <MashbillDialog {...common} category={props.category ?? null} />;
    case "ingredients":
      return <IngredientDialog open={open} onOpenChange={onOpenChange} initialName={name} {...(edit ? { edit } : {})} />;
    case "stores":
      return <StoreDialog {...common} initialName={name} />;
    case "brands":
      return <BrandDialog {...common} initialName={name} />;
    case "companies":
      return <CompanyDialog {...common} initialName={name} />;
    case "cooperages":
      return <CooperageDialog {...common} initialName={name} />;
    default:
      return <FinishDialog {...common} initialName={name} {...(props.noun ? { noun: props.noun } : edit ? { noun: "finish / cask type" } : {})} />;
  }
}

/** A bare dialog for loading, an error, or the reason a row cannot be edited. */
function Notice({
  title,
  text,
  loading = false,
  error = false,
  onOpenChange,
}: {
  title: string;
  text?: string;
  loading?: boolean;
  error?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Changes apply everywhere this is linked.</DialogDescription>
        </DialogHeader>
        {loading ? (
          <p className="p-6 text-sm text-muted-foreground">Loading…</p>
        ) : error ? (
          <p role="alert" className="p-6 text-sm text-destructive">{text}</p>
        ) : (
          <p className="p-6 text-sm text-muted-foreground">{text}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
