export type PhotoRef = { kind: "own"; id: number } | { kind: "label"; id: number };

export type OwnPhoto = {
  id: number;
  filePath: string;
  thumbPath: string | null;
  isCutout: boolean | null;
  isPrimary: boolean;
  sortOrder: number;
  caption: string | null;
  photoKind: "catalog" | "life";
};

export type LabelPhotoItem = {
  id: number;
  filePath: string;
  thumbPath: string | null;
  isCutout: boolean | null;
  isHero: boolean;
  sortOrder: number;
  caption: string | null;
};

export type LayoutRow = { ref: PhotoRef; position: number; hidden: boolean };

export type BottlePhoto = {
  ref: PhotoRef;
  filePath: string;
  thumbPath: string | null;
  isCutout: boolean | null;
  caption: string | null;
  photoKind: "catalog" | "life" | null; // null for label photos
};

export function refKey(ref: PhotoRef): string {
  return `${ref.kind}:${ref.id}`;
}

const ownToBottle = (photo: OwnPhoto): BottlePhoto => ({
  ref: { kind: "own", id: photo.id },
  filePath: photo.filePath,
  thumbPath: photo.thumbPath,
  isCutout: photo.isCutout,
  caption: photo.caption,
  photoKind: photo.photoKind,
});

const labelToBottle = (photo: LabelPhotoItem): BottlePhoto => ({
  ref: { kind: "label", id: photo.id },
  filePath: photo.filePath,
  thumbPath: photo.thumbPath,
  isCutout: photo.isCutout,
  caption: photo.caption,
  photoKind: null,
});

const copyPhoto = (photo: BottlePhoto): BottlePhoto => ({ ...photo, ref: { ...photo.ref } });

/** Shown photos (layout order, then unplaced photos in default order) and hidden label photos. */
export function orderBottlePhotos(
  own: readonly OwnPhoto[],
  label: readonly LabelPhotoItem[],
  layout: readonly LayoutRow[],
): { shown: BottlePhoto[]; hidden: BottlePhoto[] } {
  const defaults: BottlePhoto[] = [
    ...[...own]
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder || a.id - b.id)
      .map(ownToBottle),
    ...[...label]
      .sort((a, b) => Number(b.isHero) - Number(a.isHero) || a.sortOrder - b.sortOrder || a.id - b.id)
      .map(labelToBottle),
  ];
  const byKey = new Map(defaults.map((photo, rank) => [refKey(photo.ref), { photo, rank }]));

  // Stale refs (no such photo) are skipped; the first row for a ref wins; own photos cannot be hidden.
  const placed: { photo: BottlePhoto; position: number; rank: number; hidden: boolean }[] = [];
  const seen = new Set<string>();
  for (const row of layout) {
    const key = refKey(row.ref);
    const entry = byKey.get(key);
    if (!entry || seen.has(key)) continue;
    seen.add(key);
    placed.push({
      photo: entry.photo,
      position: row.position,
      rank: entry.rank,
      hidden: row.hidden && row.ref.kind === "label",
    });
  }
  placed.sort((a, b) => a.position - b.position || a.rank - b.rank);

  return {
    shown: [
      ...placed.filter((p) => !p.hidden).map((p) => copyPhoto(p.photo)),
      ...defaults.filter((photo) => !seen.has(refKey(photo.ref))).map(copyPhoto),
    ],
    hidden: placed.filter((p) => p.hidden).map((p) => copyPhoto(p.photo)),
  };
}

/** The vintage's photo, which the card falls back on between the bottle's own photos and its label's; there is no layer for it on the page until 5D. */
export type VintagePhoto = { filePath: string | null; thumbPath: string | null; isCutout: boolean | null };

export type BottleHero = { kind: "photo"; photo: BottlePhoto } | { kind: "vintage"; vintage: VintagePhoto } | null;

/**
 * The bottle's hero: what its card shows (the SQL function `bottle_hero_photo` applies the same rule). A photo the person placed
 * comes first; after those, in the default order, the bottle's own photos, then its vintage's photo, then its label's. `shown` is
 * what `orderBottlePhotos` returned and `layout` the rows it was given.
 */
export function pickHero(shown: readonly BottlePhoto[], layout: readonly LayoutRow[], vintage: VintagePhoto | null): BottleHero {
  const placed = new Set(layout.filter((row) => !row.hidden || row.ref.kind === "own").map((row) => refKey(row.ref)));
  const pick = (photo: BottlePhoto | undefined): BottleHero => (photo ? { kind: "photo", photo: copyPhoto(photo) } : null);
  const first = pick(shown.find((photo) => placed.has(refKey(photo.ref))));
  if (first) return first;
  const own = pick(shown.find((photo) => photo.ref.kind === "own"));
  if (own) return own;
  if (vintage && (vintage.thumbPath ?? vintage.filePath) !== null) return { kind: "vintage", vintage: { ...vintage } };
  return pick(shown[0]);
}

export function moveFirst(shown: readonly BottlePhoto[], ref: PhotoRef): BottlePhoto[] {
  const key = refKey(ref);
  const target = shown.find((photo) => refKey(photo.ref) === key);
  const rest = shown.filter((photo) => refKey(photo.ref) !== key).map(copyPhoto);
  return target ? [copyPhoto(target), ...rest] : shown.map(copyPhoto);
}

export function moveTo(shown: readonly BottlePhoto[], from: number, to: number): BottlePhoto[] {
  const copy = shown.map(copyPhoto);
  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < copy.length;
  if (!inRange(from) || !inRange(to) || from === to) return copy;
  const [moved] = copy.splice(from, 1);
  if (moved) copy.splice(to, 0, moved);
  return copy;
}

function takeLabel(list: readonly BottlePhoto[], labelPhotoId: number) {
  const index = list.findIndex((photo) => photo.ref.kind === "label" && photo.ref.id === labelPhotoId);
  return { index, photo: list[index] };
}

export function hide(
  shown: readonly BottlePhoto[],
  hidden: readonly BottlePhoto[],
  labelPhotoId: number,
): { shown: BottlePhoto[]; hidden: BottlePhoto[] } {
  const { index, photo } = takeLabel(shown, labelPhotoId);
  const keptShown = shown.map(copyPhoto);
  const keptHidden = hidden.map(copyPhoto);
  if (!photo) return { shown: keptShown, hidden: keptHidden };
  return {
    shown: keptShown.filter((_, i) => i !== index),
    hidden: [...keptHidden, copyPhoto(photo)],
  };
}

export function unhide(
  shown: readonly BottlePhoto[],
  hidden: readonly BottlePhoto[],
  labelPhotoId: number,
): { shown: BottlePhoto[]; hidden: BottlePhoto[] } {
  const { index, photo } = takeLabel(hidden, labelPhotoId);
  const keptShown = shown.map(copyPhoto);
  const keptHidden = hidden.map(copyPhoto);
  if (!photo) return { shown: keptShown, hidden: keptHidden };
  return {
    shown: [...keptShown, copyPhoto(photo)],
    hidden: keptHidden.filter((_, i) => i !== index),
  };
}

export function toLayout(
  shown: readonly BottlePhoto[],
  hidden: readonly BottlePhoto[],
): { order: PhotoRef[]; hidden: number[] } {
  return {
    order: shown.map((photo) => ({ ...photo.ref })),
    hidden: hidden.flatMap((photo) => (photo.ref.kind === "label" ? [photo.ref.id] : [])),
  };
}
