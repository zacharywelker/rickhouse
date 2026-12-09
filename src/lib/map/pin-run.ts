/** What one `pinMissingAction` call answers. */
export type PinBatch = { ok: true; pinned: number; missed: number[]; remaining: number } | { ok: false; error: string };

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
  onProgress?: (progress: { pinned: number; missed: number }) => void,
): Promise<{ pinned: number; missed: number; error: string | null }> {
  let skip: number[] = [];
  let pinned = 0;
  const maxCalls = Math.ceil(count / BATCH) + 2;
  for (let calls = 0; calls < maxCalls; calls++) {
    let result: PinBatch;
    try {
      result = await call(skip);
    } catch {
      return { pinned, missed: skip.length, error: "Could not reach the server. Try again." };
    }
    if (!result.ok) return { pinned, missed: skip.length, error: result.error };
    pinned += result.pinned;
    skip = [...skip, ...result.missed];
    onProgress?.({ pinned, missed: skip.length });
    if (result.remaining === 0 || (result.pinned === 0 && result.missed.length === 0)) break;
    if (pinned + skip.length >= count) break;
  }
  return { pinned, missed: skip.length, error: null };
}
