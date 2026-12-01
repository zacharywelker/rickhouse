export type GalleryAction = { kind: "hero"; id: number } | { kind: "remove"; id: number };

/** Shape of a gallery photo this model needs; real photos carry more fields, which are preserved. */
export function galleryAfter<T extends { id: number; isHero: boolean }>(
  list: readonly T[],
  action: GalleryAction,
): T[] {
  const target = list.find((photo) => photo.id === action.id);
  if (!target) return list.map((photo) => ({ ...photo }));

  if (action.kind === "hero") {
    return [
      { ...target, isHero: true },
      ...list.filter((photo) => photo.id !== action.id).map((photo) => ({ ...photo, isHero: false })),
    ];
  }

  const kept = list.filter((photo) => photo.id !== action.id).map((photo) => ({ ...photo }));
  const [first, ...others] = kept;
  if (!target.isHero || first === undefined) return kept;
  return [{ ...first, isHero: true }, ...others];
}

export function heroOf<T extends { isHero: boolean }>(list: readonly T[]): T | undefined {
  return list.find((photo) => photo.isHero);
}
