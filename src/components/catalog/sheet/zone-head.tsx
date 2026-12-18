import * as React from "react";
import { cn } from "@/lib/utils";

/** The heading of a zone of the sheet (Label, Bottle): the biggest type on the page, with a heavy rule above it. */
export function ZoneHead({
  title,
  scope,
  edited = false,
  first = false,
  children,
}: {
  title: string;
  scope: React.ReactNode;
  edited?: boolean;
  first?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-t-[3px] border-foreground pb-2", first ? "mt-2 pt-2" : "mt-10 pt-3")}>
      <div className="min-w-0">
        <div className="flex items-baseline gap-3">
          <h2 className="font-serif text-[28px] font-semibold leading-tight">{title}</h2>
          {edited ? (
            <span className="border border-foreground px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.06em]">Edited</span>
          ) : null}
        </div>
        <p className="mt-0.5 text-[12px] text-muted-foreground">{scope}</p>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}
