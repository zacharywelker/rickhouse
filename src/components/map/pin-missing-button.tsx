"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { pinMissingAction } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import type { PinnableResource } from "@/lib/map/pinnable";

/**
 * "Pin N places": looks up the places that have a city but no pin, a batch at a time (each lookup waits its turn, so it takes a
 * moment). A place that cannot be found is skipped for the rest of the run and counted at the end.
 */
export function PinMissingButton({ resource, count }: { resource: PinnableResource; count: number }) {
  const router = useRouter();
  const [state, setState] = React.useState<{ running: boolean; pinned: number; missed: number; error: string | null; finished: boolean }>({
    running: false, pinned: 0, missed: 0, error: null, finished: false,
  });

  async function run() {
    let skip: number[] = [];
    let pinned = 0;
    setState({ running: true, pinned: 0, missed: 0, error: null, finished: false });
    try {
      for (;;) {
        const result = await pinMissingAction(resource, skip);
        if (!result.ok) {
          setState({ running: false, pinned, missed: skip.length, error: result.error, finished: true });
          return;
        }
        pinned += result.pinned;
        skip = [...skip, ...result.missed];
        setState({ running: true, pinned, missed: skip.length, error: null, finished: false });
        // Every batch either pins or skips what it looked at, so this ends; an empty batch means nothing is waiting.
        if (result.remaining === 0 || (result.pinned === 0 && result.missed.length === 0)) break;
      }
      setState({ running: false, pinned, missed: skip.length, error: null, finished: true });
    } catch {
      setState({ running: false, pinned, missed: skip.length, error: "Could not reach the server. Try again.", finished: true });
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" disabled={state.running} onClick={() => void run()}>
        Pin {count} {count === 1 ? "place" : "places"}
      </Button>
      <span className="text-sm text-muted-foreground" role="status" data-testid="pin-progress">
        {state.running ? `Pinning… ${state.pinned + state.missed} of ${count}` : null}
        {state.finished && state.error === null
          ? `Pinned ${state.pinned}${state.missed > 0 ? `; couldn’t find ${state.missed}` : ""}.`
          : null}
        {state.error !== null ? state.error : null}
      </span>
    </div>
  );
}
