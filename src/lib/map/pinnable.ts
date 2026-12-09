/** The four resources that can have a pin on the map. */
export const PINNABLE = ["stores", "cooperages", "distilleries", "companies"] as const;
export type PinnableResource = (typeof PINNABLE)[number];

export function isPinnable(value: string): value is PinnableResource {
  return (PINNABLE as readonly string[]).includes(value);
}
