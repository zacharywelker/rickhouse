"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { bottleTabTitle, type TabBottle } from "@/lib/bottles/tab-title";
import { BottleTabs } from "./bottle-tabs";
import { ZoneHead } from "./zone-head";

/** The bottle zone of the edit sheet: its heading, the label's bottles as tabs (another tab opens that bottle's edit page), and the bottle's rows as the tab's panel. */
export function EditBottleZone({
  bottleId,
  labelId,
  bottles,
  children,
}: {
  bottleId: number;
  labelId: number;
  bottles: TabBottle[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const mine = bottles.find((b) => b.id === bottleId) ?? { id: bottleId, pickName: null, barrelNumber: null, batch: null };
  return (
    <>
      <ZoneHead title="The Bottle" scope={`Only this bottle: ${bottleTabTitle(mine)}`} />
      <BottleTabs
        idPrefix="bottle"
        bottles={bottles}
        selected={bottleId}
        addHref={`/bottles/add?expression=${labelId}`}
        onSelect={(id) => { if (id !== bottleId) router.push(`/bottles/${id}/edit`); }}
      />
      <div role="tabpanel" id="bottle-panel" aria-labelledby={`bottle-tab-${bottleId}`} className="flex flex-col gap-6">
        {children}
      </div>
    </>
  );
}
