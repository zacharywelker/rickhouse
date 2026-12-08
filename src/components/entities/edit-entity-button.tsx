"use client";

import { useState, type JSX } from "react";
import { EntityDialog } from "@/components/admin/entity-dialog";
import { Button } from "@/components/ui/button";

/** An entity page's Edit: the same dialog as the list's pencil, except that a rename moves this page to its new URL. */
export function EditEntityButton({ resource, id }: { resource: string; id: number }): JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Edit
      </Button>
      <EntityDialog resource={resource} open={open} onOpenChange={setOpen} recordId={id} follow />
    </>
  );
}
