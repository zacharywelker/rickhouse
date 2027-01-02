import type { MashbillInput } from "../types";

export type SpiritGroup = "bourbon" | "rye" | "malt" | "other";

export type SmartBottle = {
  id: number;
  name: string;
  spiritGroup: SpiritGroup;
  category: string | null;
  brand: string | null;
  /** Identifies one expression; equal for two copies of the same bottle. */
  expressionKey: string | null;
  finished: boolean;
  /** Lowercase. */
  finishTokens: string[];
  /** Trimmed, blanks removed. */
  distilleries: string[];
  mashbill: MashbillInput | null;
  bonded: boolean;
  trueAge: number | null;
  msrp: number | null;
  proof: number | null;
};

export type ProofKind = "recorded" | "fixed" | "estimated" | "unknown";

/** `note` is null for `recorded`. */
export type ResolvedProof = {
  value: number | null;
  kind: ProofKind;
  note: string | null;
};

/** ids best-known-proof first, unknown last. */
export type SmartFlight = { ids: number[] };
