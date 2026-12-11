"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { hasBlocking, type Problem } from "@/lib/admin/popup-problems";
import { cn } from "@/lib/utils";
import type { AdminRow } from "@/lib/admin/types";

/** What a popup needs to edit an existing row instead of making a new one. */
export type PopupEdit = {
  id: number;
  /** The row as the admin list loads it: its form values and its cells. */
  initial: AdminRow;
  /** Only from an entity page: a rename that changes the slug moves the page to its new URL. */
  follow: boolean;
  /** Called after a save that did not move the page. */
  onSaved: () => void;
  /** Swaps this popup for the generic form with every field. */
  onAllFields: () => void;
};

/**
 * The frame every add-details popup shares (add-bottle redesign, section 16): a dialog about 640px wide, a
 * title, a body that scrolls, and a footer that stays in view. Every warning is in that footer, left of Cancel,
 * in one amber style. A blocking problem disables Save; a non-blocking one ends "It will still save."
 */
export function PopupShell({
  title,
  description,
  open,
  onOpenChange,
  problems,
  saveLabel,
  saving = false,
  saveDisabled = false,
  onSave,
  footerLeft,
  children,
}: {
  title: string;
  description?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  problems: readonly Problem[];
  saveLabel: string;
  saving?: boolean;
  saveDisabled?: boolean;
  onSave: () => void;
  /** Sits at the start of the footer, before the warnings. */
  footerLeft?: React.ReactNode;
  children: React.ReactNode;
}) {
  const canSave = !saving && !saveDisabled && !hasBlocking(problems);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[640px] gap-0"
        // Enter in a single-line field saves, as it does in the other forms, unless something blocks it.
        onKeyDown={(event) => {
          const target = event.target as HTMLElement;
          // A dialog opened from inside this one (add company, in the distillery popup) is a React child of it, so its
          // keys bubble here; only keys typed in this dialog's own DOM count.
          if (!event.currentTarget.contains(target)) return;
          if (event.key !== "Enter" || target.tagName !== "INPUT" || event.defaultPrevented) return;
          // Enter that confirms an IME candidate, or a held key, is not a request to save.
          if (event.nativeEvent.isComposing || event.repeat) return;
          if (canSave) {
            event.preventDefault();
            onSave();
          }
        }}
      >
        <div className="border-b-2 border-foreground px-5 pb-3 pt-5">
          <DialogTitle className="font-display text-2xl leading-tight">{title}</DialogTitle>
          {description ? <DialogDescription className="mt-1">{description}</DialogDescription> : null}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-2">{children}</div>
        <div className="flex items-center justify-between gap-3 border-t border-border bg-card px-5 py-3">
          {footerLeft}
          <div className="flex min-w-0 flex-1 flex-col gap-1" role="status" aria-live="polite">
            {problems.map((problem) => (
              <p
                key={problem.text}
                className="border border-warning bg-warning/15 px-2 py-1 text-xs leading-snug text-foreground"
              >
                {problem.text}
                {problem.blocking || problem.notice ? null : " It will still save."}
                {problem.action ? (
                  <>
                    {" "}
                    <button type="button" onClick={problem.action.onClick} className="underline underline-offset-2">
                      {problem.action.label}
                    </button>
                  </>
                ) : null}
              </p>
            ))}
          </div>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={onSave} disabled={!canSave}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {saveLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One labelled row of a popup's body: small-caps label on the left, the field on the right. */
export function PopupRow({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_1fr] items-start gap-3 border-b border-border py-2.5 last:border-b-0">
      <label htmlFor={htmlFor} className="pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </label>
      <div>{children}</div>
    </div>
  );
}

/** A pill that is on or off, like the mashbill popup's Secret: the popup's way to show a yes/no field. */
export function PopupChip({ label, on, onToggle, disabled = false }: { label: string; on: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border border-foreground px-3 text-xs",
        on ? "bg-foreground text-background" : "bg-card hover:bg-muted",
        disabled && "cursor-not-allowed opacity-50 hover:bg-card",
      )}
    >
      {on ? <span aria-hidden="true">✓</span> : null}
      {label}
    </button>
  );
}
