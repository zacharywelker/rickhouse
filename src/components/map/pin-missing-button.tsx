"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { pinMissingAction } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { runPinning, type PinMiss } from "@/lib/map/pin-run";
import type { PinnableResource } from "@/lib/map/pinnable";

/**
 * "Pin N places": looks up the places that have a city but no pin, a batch at a time (each lookup waits its turn, so it takes a
 * moment). A place that cannot be found is skipped for the rest of the run and listed at the end.
 */
export function PinMissingButton({ resource, count }: { resource: PinnableResource; count: number }) {
  const router = useRouter();
  const [state, setState] = React.useState<{ running: boolean; pinned: number; missed: PinMiss[]; error: string | null; finished: boolean }>({
    running: false, pinned: 0, missed: [], error: null, finished: false,
  });

  async function run() {
    setState({ running: true, pinned: 0, missed: [], error: null, finished: false });
    const result = await runPinning(count, (skip) => pinMissingAction(resource, skip), (progress) =>
      setState({ running: true, ...progress, error: null, finished: false }),
    );
    setState({ running: false, pinned: result.pinned, missed: result.missed, error: result.error, finished: true });
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" disabled={state.running} onClick={() => void run()}>
        Pin {count} {count === 1 ? "place" : "places"}
      </Button>
      <span className="text-sm text-muted-foreground" role="status" data-testid="pin-progress">
        {state.running ? `Pinning… ${state.pinned + state.missed.length} of ${count}` : null}
        {state.finished && state.error === null
          ? `Pinned ${state.pinned}${state.missed.length > 0 ? `. Couldn’t pin ${state.missed.length}` : ""}.`
          : null}
        {state.error !== null ? state.error : null}
      </span>
      {!state.running && state.missed.length > 0 ? (
        <ul aria-label="Places that couldn’t be pinned" className="basis-full list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {state.missed.map(({ id, name, place }) => <li key={id}>{name} · {place}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
