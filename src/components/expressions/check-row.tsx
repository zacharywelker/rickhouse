import * as React from "react";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

const row = "flex w-full items-center gap-2 px-2 py-2 text-left text-sm hover:bg-muted";

/** One tickable line in a filter list. "mixed" is a family with some of its styles picked on their own: a dash in the tick's place. */
export function CheckRow({ checked, onToggle, className, children }: { checked: boolean | "mixed"; onToggle: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={onToggle} className={cn(row, className)}>
      {checked === "mixed" ? <Minus aria-hidden className="size-4 shrink-0 text-primary opacity-100" /> : <Check aria-hidden className={cn("size-4 shrink-0", checked ? "text-primary opacity-100" : "opacity-0")} />}
      {children}
    </button>
  );
}

export const Count = ({ n }: { n: number }) => <span className="ml-auto pl-2 text-xs tabular-nums text-muted-foreground">{n}</span>;
