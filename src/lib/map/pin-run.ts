export type PinMiss = { id: number; name: string; place: string };

/** What one `pinMissingAction` call answers. */
export type PinBatch = { ok: true; pinned: number; missed: PinMiss[]; remaining: number } | { ok: false; error: string };

/** The server looks at ten rows a call (`PIN_BATCH` in pin-missing.ts); the run's limit is worked out from it. */
const BATCH = 10;

/**
 * The "Pin N places" loop: ask for batches until nothing is waiting, carrying the ids that could not be found so they are not tried
 * again. It must end whatever the server says, because each call is a round of lookups against someone else's service, so it also
 * stops once every place that was waiting at the start has been looked at, and never makes more than a few calls beyond what `count`
 * places need.
 */
export async function runPinning(
  count: number,
  call: (skip: number[]) => Promise<PinBatch>,
  onProgress?: (progress: { pinned: number; missed: PinMiss[] }) => void,
): Promise<{ pinned: number; missed: PinMiss[]; error: string | null }> {
  let missed: PinMiss[] = [];
  let pinned = 0;
  const maxCalls = Math.ceil(count / BATCH) + 2;
  for (let calls = 0; calls < maxCalls; calls++) {
    let result: PinBatch;
    try {
      result = await call(missed.map(({ id }) => id));
    } catch {
      return { pinned, missed, error: "Could not reach the server. Try again." };
    }
    if (!result.ok) return { pinned, missed, error: result.error };
    pinned += result.pinned;
    missed = [...missed, ...result.missed];
    onProgress?.({ pinned, missed });
    if (result.remaining === 0 || (result.pinned === 0 && result.missed.length === 0)) break;
    if (pinned + missed.length >= count) break;
  }
  return { pinned, missed, error: null };
}
