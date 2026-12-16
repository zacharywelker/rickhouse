"use client";

import * as React from "react";
import { moveTargetAction, type CatalogHit } from "@/app/(app)/bottles/add/actions";
import type { CatalogLabel } from "@/lib/expressions/catalog";
import type { TabBottle } from "@/lib/bottles/tab-title";

export type MoveTarget = { label: CatalogLabel; bottles: TabBottle[] };

/**
 * Change label's state: the search panel (open or not), the label picked to move the bottle to (`moving`), and a note when the pick was
 * the bottle's own label or could not be loaded. `onMove` is told the target when it is loaded, so the page can swap what it shows.
 */
export function useMoveTarget(currentLabelId: number, onMove: (target: MoveTarget) => void) {
  const [panel, setPanel] = React.useState(false);
  const [moving, setMoving] = React.useState<MoveTarget | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const pick = async (hit: CatalogHit) => {
    if (loading) return;
    if (hit.id === currentLabelId) {
      setPanel(false);
      setNote("This bottle is already on that label.");
      return;
    }
    setLoading(true);
    const target = await moveTargetAction(hit.id).catch((): null => null);
    setLoading(false);
    if (!target) {
      setNote("Could not load that label. Try again.");
      return;
    }
    setNote(null);
    setPanel(false);
    setMoving(target);
    onMove(target);
  };
  return {
    panel,
    moving,
    note,
    loading,
    togglePanel: () => { setNote(null); setPanel((open) => !open); },
    closePanel: () => setPanel(false),
    clear: () => { setMoving(null); setNote(null); },
    pick,
  };
}
