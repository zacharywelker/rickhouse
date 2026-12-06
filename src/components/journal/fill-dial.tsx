"use client";

import { FillGauge } from "@/components/bottles/fill-gauge";
import { TOGGLE } from "@/components/sheet/chip-styles";
import type { FieldGroup } from "@/db/schema";
import { fillWords } from "@/lib/journal/fill";
import { dialChanged, bottleFields, moveDial, type BottleOrig, type ComposerState } from "./composer-state";

const LABEL = "Fill level. Drag or use the arrow keys to change it.";

/**
 * The small fill dial beside the bottle chip (the mock's `fillDialHTML` / `bindFillDial`, journal-interactive-final.html lines
 * 541-554): a 34px `FillGauge`, then "Full → ½ full" with a Reset link once it differs from the bottle, and "Mark it finished" at
 * Empty. Words only. Nothing is written until Save; the composer builds the bottle changes from this state.
 */
export function FillDial({ state, orig, group, today, change }: {
  state: ComposerState;
  orig: BottleOrig;
  group: string;
  today: string;
  change: (patch: (previous: ComposerState) => Partial<ComposerState>) => void;
}) {
  const changed = dialChanged(state, orig);
  return (
    <span className="inline-flex flex-wrap items-center gap-2.5">
      <span className="inline-flex items-center px-[3px] py-[3px]">
        <FillGauge
          value={state.fillPct} sealed={state.sealed} height={34} label={LABEL} fieldGroup={group as FieldGroup}
          onChange={(value) => change((previous) => moveDial(previous, orig, value, today))}
        />
      </span>
      {changed ? (
        <span data-testid="fill-caption" className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          {fillWords(orig.fillPct, orig.sealed)} → {fillWords(state.fillPct, state.sealed)}
          <button type="button" onClick={() => change(() => bottleFields(orig))} className="text-[11px] underline underline-offset-2 hover:text-foreground">Reset</button>
        </span>
      ) : null}
      {state.fillPct === 0 && !state.sealed ? (
        <label className={TOGGLE}>
          <input type="checkbox" checked={state.finished} onChange={(event) => change(() => ({ finished: event.target.checked }))} className="size-3.5 accent-foreground" />
          Mark it finished
        </label>
      ) : null}
    </span>
  );
}
