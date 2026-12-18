import { cn } from "@/lib/utils";

export type BottleLife = "sealed" | "open" | "finished";

const SEGMENTS: { state: BottleLife; label: string }[] = [
  { state: "sealed", label: "Sealed" },
  { state: "open", label: "Open" },
  { state: "finished", label: "Finished" },
];

/** Where a bottle is in its life: three buttons the width of the dial. Each only reports the click; the confirmations live in FillControl. */
export function StatusSegments({ state, onSeal, onOpen, onFinish, busy = false }: {
  state: BottleLife;
  onSeal: () => void;
  onOpen: () => void;
  onFinish: () => void;
  busy?: boolean;
}) {
  const click = { sealed: onSeal, open: onOpen, finished: onFinish };
  return (
    <div role="group" aria-label="Bottle status" className="grid w-full grid-cols-3 border border-foreground text-xs">
      {SEGMENTS.map(({ state: s, label }) => (
        <button
          key={s}
          type="button"
          aria-pressed={state === s}
          disabled={busy}
          onClick={click[s]}
          className={cn(
            "px-1 py-1 not-first:border-l not-first:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60",
            state === s ? "bg-foreground text-background" : "bg-transparent hover:bg-muted",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
