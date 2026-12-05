"use client";

import { useEffect, useState, type JSX } from "react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { adminEditSpecAction } from "@/app/(app)/admin/actions";
import { ResourceForm } from "@/components/admin/resource-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { pathAfterEdit } from "@/lib/admin/edit-redirect";
import type { ResourceFormSpec } from "@/lib/admin/types";

export function EditEntityButton({ resource, id }: { resource: string; id: number }): JSX.Element {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  async function onSaved() {
    setOpen(false);
    try {
      const spec = await adminEditSpecAction(resource, id);
      const target = spec.ok && spec.row ? pathAfterEdit(resource, spec.row, pathname) : null;
      if (target) router.replace(target as Route);
      else router.refresh();
    } catch {
      router.refresh();
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Edit</Button>
      </DialogTrigger>
      {open ? <EditDialog resource={resource} id={id} onSaved={onSaved} /> : null}
    </Dialog>
  );
}

/** Mounted for each opening, so neither a previous spec nor form state is reused. */
function EditDialog({ resource, id, onSaved }: { resource: string; id: number; onSaved: () => void }) {
  const [spec, setSpec] = useState<ResourceFormSpec | null>(null);

  useEffect(() => {
    let active = true;
    adminEditSpecAction(resource, id).then(
      (result) => { if (active) setSpec(result); },
      () => { if (active) setSpec({ ok: false, error: "Could not load this item. Try opening it again." }); },
    );
    return () => { active = false; };
  }, [resource, id]);

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{spec?.ok ? `Edit ${spec.singular.toLowerCase()}` : "Edit"}</DialogTitle>
        <DialogDescription>Changes apply everywhere this is linked.</DialogDescription>
      </DialogHeader>
      {spec === null ? (
        <p className="p-6 text-sm text-muted-foreground">Loading…</p>
      ) : !spec.ok ? (
        <p role="alert" className="p-6 text-sm text-destructive">{spec.error}</p>
      ) : spec.row?.locked ? (
        <p className="p-6 text-sm text-muted-foreground">{spec.row.locked.reason}</p>
      ) : spec.row ? (
        <ResourceForm
          resourceKey={resource}
          singular={spec.singular}
          fields={spec.fields}
          options={spec.options}
          row={spec.row}
          onSaved={onSaved}
        />
      ) : null}
    </DialogContent>
  );
}
