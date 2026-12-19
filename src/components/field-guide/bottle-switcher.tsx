"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import type { SwitcherItem } from "@/lib/field-guide/bottle-names";

function text(item: SwitcherItem) {
  return item.count > 1 ? `Sealed × ${item.count}` : item.label.main;
}

/** Bottles of one label, as links. Renders nothing for a lone bottle. */
export function BottleSwitcher({ items, more, selectedId }: { items: SwitcherItem[]; more: SwitcherItem[]; selectedId: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  if ([...items, ...more].reduce((n, i) => n + i.count, 0) < 2) return null;

  const link = (item: SwitcherItem, menu = false) => {
    const selected = item.ids.includes(selectedId);
    const name = text(item);
    const status = item.count > 1 ? null : item.label.status;
    return (
      <Link
        key={item.ids[0]}
        href={`/bottles/${item.ids[0]}` as Route}
        className="fg-switch-item"
        role={menu ? "menuitem" : undefined}
        aria-current={selected ? "page" : undefined}
        title={status ? `${name} · ${status}` : name}
        onClick={() => setOpen(false)}
      >
        <span className="fg-switch-main">{name}</span>
        {status ? <span className="fg-switch-status">{status}</span> : null}
      </Link>
    );
  };

  return (
    <nav className="fg-switcher" aria-label="Bottles of this label">
      {items.map((i) => link(i))}
      {more.length ? (
        <div className="fg-switch-more" ref={ref}>
          <button type="button" className="fg-switch-item" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            +{more.length}
          </button>
          {open ? <div className="fg-switch-menu" role="menu">{more.map((i) => link(i, true))}</div> : null}
        </div>
      ) : null}
    </nav>
  );
}
