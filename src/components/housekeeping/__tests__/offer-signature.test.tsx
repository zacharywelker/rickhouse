import { describe, expect, it, vi } from "vitest";

// The section imports the card, which imports server actions that never run here.
vi.mock("@/app/(app)/housekeeping/duplicate-actions", () => ({ mergePairAction: vi.fn(), dismissPairAction: vi.fn() }));

import { offerSignature } from "../duplicates-section";
import type { MergePreview } from "@/lib/housekeeping/merge-reference";

const preview = (adoptable: MergePreview["adoptable"]): MergePreview => ({ moves: [], adoptable, blocked: null });
const gap = { field: "proof", label: "Proof", value: "100", display: "100", current: null, defaultOn: true };
const conflict = { ...gap, display: "101", current: "100", defaultOn: false };

describe("offerSignature", () => {
  it("changes when an offer turns from a gap into a conflict, so the card starts its ticks afresh", () => {
    const before = offerSignature({ aKeeps: preview([gap]), bKeeps: preview([]) });
    const after = offerSignature({ aKeeps: preview([conflict]), bKeeps: preview([]) });
    expect(after).not.toBe(before);
    // Even when only the default flips and the values stay put.
    expect(offerSignature({ aKeeps: preview([{ ...gap, defaultOn: false }]), bKeeps: preview([]) })).not.toBe(before);
  });

  it("changes when the other direction's offers change, and is the same when nothing changed", () => {
    const base = { aKeeps: preview([gap]), bKeeps: preview([conflict]) };
    expect(offerSignature(base)).toBe(offerSignature({ aKeeps: preview([gap]), bKeeps: preview([conflict]) }));
    expect(offerSignature(base)).not.toBe(offerSignature({ aKeeps: preview([gap]), bKeeps: preview([]) }));
  });

  it("is empty-shaped when there is nothing to offer", () => {
    expect(offerSignature({ aKeeps: preview([]), bKeeps: preview([]) })).toBe("|");
  });
});
