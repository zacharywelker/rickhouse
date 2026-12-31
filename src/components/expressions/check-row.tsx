import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const row = "flex w-full items-center gap-2 px-2 py-2 text-left text-sm hover:bg-muted";

/** One tickable line in a filter list. "mixed" is a family with only some of its styles ticked: no icon, just the state. */
export function CheckRow({ checked, onToggle, label, className, children }: { checked: boolean | "mixed"; onToggle: () => void; label?: string; className?: string; children: React.ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} onClick={onToggle} className={cn(row, className)}>
      <Check aria-hidden className={cn("size-4 shrink-0", checked === true ? "text-primary opacity-100" : "opacity-0")} />
      {children}
    </button>
  );
}

export const Count = ({ n }: { n: number }) => <span className="ml-auto pl-2 text-xs tabular-nums text-muted-foreground">{n}</span>;
