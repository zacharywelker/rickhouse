"use client";

import * as React from "react";
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import type { ColumnMenuId, ColumnMenuItem } from "@/lib/bulk-editor/column-menu";

/** The right-click menu on a column header; a separator is drawn between the groups. */
export function ColumnMenuContent({ items, handlers, onCloseAutoFocus }: { items: ColumnMenuItem[]; handlers: Record<ColumnMenuId, () => void>; onCloseAutoFocus: (event: Event) => void }) {
  return (
    <ContextMenuContent onCloseAutoFocus={onCloseAutoFocus}>
      {items.map((item, index) => (
        <React.Fragment key={item.id}>
          {index > 0 && items[index - 1]!.group !== item.group ? <ContextMenuSeparator /> : null}
          <ContextMenuItem disabled={item.disabled !== undefined} title={item.disabled} aria-describedby={item.disabled ? `column-menu-why-${item.id}` : undefined} onSelect={() => handlers[item.id]()}>
            <span>{item.label}</span>
            {item.disabled ? <span aria-hidden id={`column-menu-why-${item.id}`} className="text-xs opacity-80">{item.disabled}</span> : null}
          </ContextMenuItem>
        </React.Fragment>
      ))}
    </ContextMenuContent>
  );
}
