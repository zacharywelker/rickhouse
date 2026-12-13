import { describe, expect, it, vi } from "vitest";
import { runPinning, type PinBatch } from "../pin-run";

const miss = (id: number) => ({ id, name: `Store ${id}`, place: "Nowhereville, Kentucky" });
const batch = (pinned: number, missed: number[], remaining: number): PinBatch => ({
  ok: true, pinned, missed: missed.map(miss), remaining,
});

describe("runPinning", () => {
  it("carries the ids that could not be found into the next call, and stops when nothing is waiting", async () => {
    const call = vi.fn<(skip: number[]) => Promise<PinBatch>>().mockResolvedValueOnce(batch(8, [3, 4], 5)).mockResolvedValueOnce(batch(5, [], 0));
    const result = await runPinning(15, call);
    expect(call.mock.calls.map(([skip]) => skip)).toEqual([[], [3, 4]]);
    expect(result).toEqual({ pinned: 13, missed: [miss(3), miss(4)], error: null });
  });

  it("stops on a batch that looked at nothing", async () => {
    const call = vi.fn<(skip: number[]) => Promise<PinBatch>>().mockResolvedValue(batch(0, [], 7));
    expect(await runPinning(7, call)).toEqual({ pinned: 0, missed: [], error: null });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("ends even when the server keeps finding more to look at and pins nothing", async () => {
    let next = 1;
    const call = vi.fn<(skip: number[]) => Promise<PinBatch>>().mockImplementation(async () => batch(0, [next++], 999));
    await runPinning(25, call);
    // Three batches of ten cover 25 places; two more is the hard limit.
    expect(call.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it("stops once every place that was waiting has been looked at", async () => {
    let next = 1;
    const call = vi.fn<(skip: number[]) => Promise<PinBatch>>().mockImplementation(async () => batch(2, [next++, next++], 50));
    const result = await runPinning(8, call);
    expect(result.pinned + result.missed.length).toBeGreaterThanOrEqual(8);
    // Each call looks at four places (two pinned, two missed): after the second, all eight that were waiting have been looked at.
    expect(call.mock.calls.length).toBe(2);
  });

  it("reports a refusal with what was done so far", async () => {
    const call = vi.fn<(skip: number[]) => Promise<PinBatch>>().mockResolvedValueOnce(batch(4, [9], 6)).mockResolvedValueOnce({ ok: false, error: "Place lookups are switched off on this install." });
    expect(await runPinning(11, call)).toEqual({ pinned: 4, missed: [miss(9)], error: "Place lookups are switched off on this install." });
  });

  it("reports a call that throws", async () => {
    const call = vi.fn<(skip: number[]) => Promise<PinBatch>>().mockRejectedValue(new Error("network"));
    expect(await runPinning(3, call)).toEqual({ pinned: 0, missed: [], error: "Could not reach the server. Try again." });
  });

  it("tells the caller how it is going after each batch", async () => {
    const seen: Array<{ pinned: number; missed: ReturnType<typeof miss>[] }> = [];
    const call = vi.fn<(skip: number[]) => Promise<PinBatch>>().mockResolvedValueOnce(batch(10, [], 4)).mockResolvedValueOnce(batch(4, [], 0));
    await runPinning(14, call, (progress) => seen.push(progress));
    expect(seen).toEqual([{ pinned: 10, missed: [] }, { pinned: 14, missed: [] }]);
  });
});
