"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { RegionShape } from "@/lib/map/place-regions";

export function RegionCard({ region, onClose }: { region: RegionShape; onClose: () => void }) {
  const heading = useId();
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    close.current?.focus();
  }, [region.key]);

  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [onClose]);

  return (
    <section aria-labelledby={heading} className="mt-2 border border-border bg-background p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={heading} className="font-medium">{region.label}</h2>
          <p className="text-xs text-muted-foreground">{region.count} {region.count === 1 ? "record" : "records"}</p>
        </div>
        <Button ref={close} type="button" variant="outline" size="sm" onClick={onClose}>Close</Button>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {region.records.map(({ id, href, name }) => (
          <li key={id}>
            <Link href={href as Route} className="underline underline-offset-4">{name}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
