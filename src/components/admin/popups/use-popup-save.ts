"use client";

import * as React from "react";
import { createdOptionAction, saveEntityEditAction, saveResourceAction } from "@/app/(app)/admin/actions";
import { DETAILED_RESOURCES, IDLE_RESULT, type Option } from "@/lib/admin/types";
import type { PopupEdit } from "./popup-shell";

/**
 * What every popup does with its finished form: save it (an add, or an edit of `edit`'s row), hand a picker the new row
 * as an option, close. A failure stays in `serverError` (the popup shows it as a notice) so the person can try again.
 * Results that arrive after the popup closed are ignored.
 */
export function usePopupSave({
  resource,
  edit,
  onCreated,
  onOpenChange,
}: {
  resource: string;
  edit?: PopupEdit | undefined;
  onCreated?: ((option: Option) => void) | undefined;
  onOpenChange: (open: boolean) => void;
}) {
  const [saving, setSaving] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const mounted = React.useRef(true);

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const clearError = React.useCallback(() => setServerError(null), []);

  const save = React.useCallback(
    async (form: FormData) => {
      if (saving) return;
      setSaving(true);
      setServerError(null);
      try {
        if (edit) {
          // From an entity page a rename moves the page (the action redirects); from a list or a picker it must not.
          const action = edit.follow ? saveEntityEditAction : saveResourceAction;
          const result = await action(resource, edit.id, IDLE_RESULT, form);
          if (!mounted.current) return;
          if (!result.ok) {
            setServerError(result.error);
            return;
          }
          edit.onSaved();
          onOpenChange(false);
          return;
        }

        const result = await saveResourceAction(resource, null, IDLE_RESULT, form);
        if (!mounted.current) return;
        if (!result.ok) {
          setServerError(result.error);
          return;
        }
        // A list's Add has nothing to hand back; a picker gets the new row as its option.
        if (!onCreated || result.createdId === undefined || !(DETAILED_RESOURCES as readonly string[]).includes(resource)) {
          onOpenChange(false);
          return;
        }
        const created = await createdOptionAction(resource, result.createdId);
        if (!mounted.current) return;
        if (created.ok) {
          onCreated(created.option);
          onOpenChange(false);
        } else {
          setServerError("It was saved, but could not be chosen here. Close this and pick it from the list.");
        }
      } catch {
        if (mounted.current) setServerError("Could not reach the server. Try again.");
      } finally {
        if (mounted.current) setSaving(false);
      }
    },
    [saving, edit, resource, onCreated, onOpenChange],
  );

  return { saving, serverError, clearError, save };
}
