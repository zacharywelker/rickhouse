"use client";

import { useMemo, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { descriptorKey, WHEELS, type WheelId } from "@/lib/tasting-wheels";
import { flavorWord } from "@/lib/journal/flavors";
import { cn } from "@/lib/utils";
import { WheelRing } from "./wheel-ring";

const FLAVOR = "inline-flex h-[26px] items-center rounded-full border border-foreground px-[11px] text-[13px] leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The flavor wheel (the mock's `renderWheel`, lines 897-905, and iOS `FlavorWheelScreen`): the ring chooses a category, the chosen
 * category's groups are chips to toggle, "Picked" lists everything chosen. One fixed size, so nothing scrolls and nothing moves
 * between categories. The tags are the stored keys; the screen shows their words.
 */
export function FlavorWheelDialog({ wheelId, subject, tags, onChange, open, onOpenChange, returnFocus }: {
  wheelId: WheelId;
  subject: string;
  tags: string[];
  onChange: (tags: string[]) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: () => void;
}) {
  const wheel = WHEELS[wheelId];
  const [chosen, setChosen] = useState<number | null>(null);
  // The category the person last chose; until then the first one holding a chosen flavor, else the first (as iOS does).
  const selected = useMemo(() => {
    if (chosen !== null && chosen < wheel.categories.length) return chosen;
    const first = wheel.categories.findIndex((category) => category.groups.some((group) => group.descriptors.some((word) => tags.includes(descriptorKey(wheelId, category.name, group.name, word)))));
    return first >= 0 ? first : 0;
  }, [chosen, wheel, wheelId, tags]);
  const category = wheel.categories[selected]!;
  const keyOf = (groupName: string | null, word: string) => descriptorKey(wheelId, category.name, groupName, word);
  const picked = category.groups.reduce((n, group) => n + group.descriptors.filter((word) => tags.includes(keyOf(group.name, word))).length, 0);
  const toggle = (key: string) => onChange(tags.includes(key) ? tags.filter((tag) => tag !== key) : [...tags, key]);
  // The name wraps to two lines in the hole, as iOS lets it.
  const holeName = category.name;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setChosen(null); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/45" />
        <DialogPrimitive.Content
          onCloseAutoFocus={(event) => { event.preventDefault(); returnFocus(); }}
          // The mock's `.dlg` (line 96): one size, 980 wide and 520 tall.
          className="fixed top-1/2 left-1/2 z-50 box-border flex h-[520px] max-h-[calc(100dvh-1rem)] w-[980px] max-w-[calc(100vw-1rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[8px] border border-foreground bg-background px-[22px] pt-4 pb-3.5"
        >
          <div className="mb-2.5 flex flex-none items-center justify-between border-b-2 border-foreground pb-2">
            <div>
              <DialogPrimitive.Title className="inline font-display text-lg font-semibold">{wheel.name}</DialogPrimitive.Title>
              {subject ? <span className="text-[13px] text-muted-foreground"> · {subject}</span> : null}
            </div>
            <DialogPrimitive.Close className="inline-flex h-[34px] items-center justify-center rounded-[8px] border border-foreground bg-foreground px-4 text-[13px] font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Done</DialogPrimitive.Close>
          </div>
          <DialogPrimitive.Description className="sr-only">Choose a category on the wheel, then pick its flavors.</DialogPrimitive.Description>
          {/* Phones: the ring on top and the flavors below, the whole body scrolling; from 720px the ring and the flavors sit side by side as in the mock. */}
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto min-[720px]:flex-row min-[720px]:gap-[26px] min-[720px]:overflow-visible">
            <div className="mx-auto w-full max-w-[300px] flex-none min-[720px]:mx-0 min-[720px]:w-[300px]">
              <div className="relative h-[300px] w-[300px]">
                <WheelRing wheel={wheel} selected={selected} onSelect={setChosen} />
                <div data-testid="wheel-hole" className="pointer-events-none absolute top-1/2 left-1/2 w-[107px] -translate-x-1/2 -translate-y-1/2 text-center">
                  <div data-testid="wheel-category" className="font-display text-lg leading-tight font-semibold">{holeName}</div>
                  <div className="text-[11px] font-medium text-muted-foreground">{picked === 0 ? "none picked" : `${picked} picked`}</div>
                </div>
              </div>
              {/* Keyboard users cannot reach slices one by one: the same choice as a list (iOS gives VoiceOver a picker too). */}
              <select
                aria-label="Category" value={selected} onChange={(event) => setChosen(Number(event.target.value))}
                className="sr-only focus:not-sr-only focus:mt-2 focus:w-full focus:border focus:border-foreground focus:bg-background focus:text-[13px]"
              >
                {wheel.categories.map((item, i) => <option key={item.name} value={i}>{item.name}</option>)}
              </select>
              <p className="mt-3 text-center text-xs text-muted-foreground">Tap a slice, then pick flavors.</p>
              <div className="mt-2.5 h-[68px] overflow-hidden border-t-2 border-foreground pt-1.5 text-[13px] font-medium">
                <span className="mb-0.5 block text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase">Picked</span>
                <span data-testid="wheel-picked" className="line-clamp-3">
                  {tags.length > 0 ? tags.map(flavorWord).join(", ") : <span className="font-normal text-muted-foreground">Nothing yet</span>}
                </span>
              </div>
            </div>
            {/* From 1000px wide the column never scrolls (the dialog is sized for the biggest category); narrower, it scrolls instead of clipping. */}
            <div data-testid="wheel-chips" role="region" aria-label={`${category.name} flavors`} tabIndex={0} className="w-full min-w-0 flex-none min-[720px]:min-h-0 min-[720px]:flex-1 min-[720px]:overflow-y-auto min-[1000px]:overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {category.groups.map((group) => (
                <div key={group.name ?? category.name} className="flex items-start gap-3 border-t border-foreground/18 py-1.5 first:border-t-0 first:pt-0">
                  <span className="w-[92px] flex-none pt-[5px] text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{group.name ?? category.name}</span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    {group.descriptors.map((word) => {
                      const key = keyOf(group.name, word);
                      const on = tags.includes(key);
                      return (
                        <button key={key} type="button" aria-pressed={on} onClick={() => toggle(key)} className={cn(FLAVOR, on && "bg-foreground font-semibold text-background")}>{word}</button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <p className="mt-2 flex-none text-[11px] text-muted-foreground">From the {wheel.credit.replace(/^The /, "")}.</p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
