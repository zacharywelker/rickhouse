import { Button } from "@/components/ui/button";

/** Said at the top of the sheet while a bottle is being moved: nothing is written until Save, and Undo move puts the page back. */
export function MoveBanner({ from, to, onUndo }: { from: string; to: string; onUndo: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-2 border-foreground bg-card px-3 py-2 text-[13px]">
      <p className="min-w-0 flex-1">
        Moving this bottle from {from} to {to}. Nothing is saved until you press Save. Its tasting notes and tournament entries move with it, blank specs follow the new label, and the label version resets.
      </p>
      <Button type="button" variant="outline" onClick={onUndo} className="h-[25px] rounded-none px-2 text-[12px]">Undo move</Button>
    </div>
  );
}
