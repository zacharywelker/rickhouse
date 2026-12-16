"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { bottleTabTitle, type TabBottle } from "@/lib/bottles/tab-title";
import { BottleTabs } from "./bottle-tabs";
import { DELETE_BUTTON, ZONE_BUTTON } from "./styles";
import { ZoneHead } from "./zone-head";

/**
 * The bottle zone of the edit sheet: its heading, the label's bottles as tabs (another tab opens that bottle's edit page), and the
 * bottle's rows as the tab's panel. On the label's own page no bottle is picked (`bottleId` null): the tabs lead to the bottles and a
 * note says so, with no rows and no Delete bottle.
 */
export function EditBottleZone({
  bottleId,
  labelId,
  bottles,
  onDelete,
  bar,
  onChangeLabel,
  moving = false,
  guard,
  children,
}: {
  bottleId: number | null;
  labelId: number;
  bottles: TabBottle[];
  onDelete?: () => void;
  /** The delete confirmation, under the header. */
  bar?: React.ReactNode;
  /** Change label: offered with a bottle picked and no move under way. */
  onChangeLabel?: () => void;
  /** The bottle is being moved: `bottles` are the target's, this bottle's tab is added by the caller and marked "Moving here". */
  moving?: boolean;
  /** Runs a tab's move through the unsaved-changes prompt; without it a tab click goes straight there. */
  guard?: (go: () => void) => void;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const mine = bottles.find((b) => b.id === bottleId) ?? { id: bottleId ?? 0, pickName: null, barrelNumber: null, batch: null };
  return (
    <>
      <ZoneHead title="The Bottle" scope={bottleId === null ? "" : `Only this bottle: ${bottleTabTitle(mine)}`}>
        {bottleId !== null && !moving ? (
          <>
            <button type="button" className={ZONE_BUTTON} onClick={onChangeLabel}>Change label</button>
            <button type="button" className={DELETE_BUTTON} onClick={onDelete}>Delete bottle</button>
          </>
        ) : null}
      </ZoneHead>
      {bar}
      <BottleTabs
        idPrefix="bottle"
        bottles={bottles}
        selected={moving ? null : bottleId}
        movingHere={moving && bottleId !== null ? bottleId : undefined}
        addHref={moving ? null : `/bottles/add?expression=${labelId}`}
        onAdd={() => {
          const go = () => router.push(`/bottles/add?expression=${labelId}`);
          if (guard) guard(go); else go();
        }}
        onSelect={(id) => {
          if (moving || id === bottleId) return;
          const go = () => router.push(`/bottles/${id}/edit`);
          if (guard) guard(go); else go();
        }}
      />
      {bottleId === null ? (
        <p className="text-[13px] text-muted-foreground">Pick a bottle above to edit it, or add one. You can edit the label on its own.</p>
      ) : (
        <div role="tabpanel" id="bottle-panel" aria-labelledby={`bottle-tab-${bottleId}`} className="flex flex-col gap-6">
          {children}
        </div>
      )}
    </>
  );
}
