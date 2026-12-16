"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const BTN = "h-[26px] border bg-card px-2.5 text-[12px] font-medium leading-none transition-colors";

/** A red-outlined bar asking before something is lost. `blocked` means it cannot be done: no confirm button, and Keep reads Close. */
export function ConfirmBar({
  message,
  confirmLabel,
  onConfirm,
  onKeep,
  blocked = false,
}: {
  message: string;
  confirmLabel?: string;
  onConfirm?: () => void;
  onKeep: () => void;
  blocked?: boolean;
}) {
  const keepRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => keepRef.current?.focus(), []);
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-destructive bg-card px-3 py-2 text-[13px]">
      <span>{message}</span>
      <span className="flex items-center gap-2">
        {!blocked && onConfirm ? (
          <button type="button" onClick={onConfirm} className={cn(BTN, "border-destructive text-destructive hover:bg-destructive hover:text-white")}>
            {confirmLabel ?? "Confirm"}
          </button>
        ) : null}
        <button ref={keepRef} type="button" onClick={onKeep} className={cn(BTN, "border-success text-success hover:bg-success hover:text-white")}>
          {blocked ? "Close" : "Keep it"}
        </button>
      </span>
    </div>
  );
}
