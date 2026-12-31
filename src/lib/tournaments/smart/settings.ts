export type PullKey = "brand" | "dist" | "tok" | "mash" | "bond" | "age" | "price";

export const PULL_KEYS: readonly PullKey[] = [
  "brand",
  "dist",
  "tok",
  "mash",
  "bond",
  "age",
  "price",
];

export type SmartSettings = {
  type: boolean;
  fin: boolean;
  dgrp: boolean;
  mgrp: boolean;
} & Record<PullKey, number>;

export const DEFAULT_SMART_SETTINGS: SmartSettings = {
  type: true,
  fin: true,
  dgrp: false,
  mgrp: false,
  brand: 6,
  dist: 3,
  tok: 3,
  mash: 5,
  bond: 3,
  age: 2,
  price: 1,
};

const BOOL_KEYS = ["type", "fin", "dgrp", "mgrp"] as const;

// Finite number -> round -> 0..10; anything else falls back to the default.
function clampPull(raw: unknown, fallback: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.min(10, Math.max(0, Math.round(raw)));
}

export function normalizeSettings(raw: unknown): SmartSettings {
  const src: Record<string, unknown> =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const out = { ...DEFAULT_SMART_SETTINGS };
  for (const k of BOOL_KEYS) {
    if (typeof src[k] === "boolean") out[k] = src[k] as boolean;
  }
  for (const k of PULL_KEYS) {
    out[k] = clampPull(src[k], DEFAULT_SMART_SETTINGS[k]);
  }
  return out;
}

export function isDefaultSettings(s: SmartSettings): boolean {
  return (
    (BOOL_KEYS as readonly string[]).every(
      (k) => s[k as keyof SmartSettings] === DEFAULT_SMART_SETTINGS[k as keyof SmartSettings],
    ) && PULL_KEYS.every((k) => s[k] === DEFAULT_SMART_SETTINGS[k])
  );
}
