export type PhotoRef =
  | { kind: "own"; id: number }
  | { kind: "label"; id: number }
  | { kind: "vintage"; id: number }; // for a vintage, id is the release id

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

/** The bottle's vintage (release) photo. `name` is the text for the photo's tag, e.g. "Vintage 2023". */
export type VintageItem = {
  id: number;
  name: string;
  filePath: string | null;
  thumbPath: string | null;
  isCutout: boolean | null;
};

export type LayoutRow = { ref: PhotoRef; position: number; hidden: boolean };

export type BottlePhoto = {
  ref: PhotoRef;
  filePath: string;
  thumbPath: string | null;
  isCutout: boolean | null;
  caption: string | null;
  photoKind: "catalog" | "life" | null; // null for label and vintage photos
  note: string | null; // the vintage's name for a vintage photo; null otherwise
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
  note: null,
});

const labelToBottle = (photo: LabelPhotoItem): BottlePhoto => ({
  ref: { kind: "label", id: photo.id },
  filePath: photo.filePath,
  thumbPath: photo.thumbPath,
  isCutout: photo.isCutout,
  caption: photo.caption,
  photoKind: null,
  note: null,
});

const vintageToBottle = (vintage: VintageItem, filePath: string): BottlePhoto => ({
  ref: { kind: "vintage", id: vintage.id },
  filePath,
  thumbPath: vintage.thumbPath,
  isCutout: vintage.isCutout,
  caption: null,
  photoKind: null,
  note: vintage.name,
});

const copyPhoto = (photo: BottlePhoto): BottlePhoto => ({ ...photo, ref: { ...photo.ref } });

/**
 * Shown photos (layout order, then unplaced photos in default order) and hidden photos. The default order is own photos,
 * then the vintage's photo (when usable), then label photos. The first shown photo is the bottle's hero.
 */
export function orderBottlePhotos(
  own: readonly OwnPhoto[],
  label: readonly LabelPhotoItem[],
  layout: readonly LayoutRow[],
  vintage: VintageItem | null,
): { shown: BottlePhoto[]; hidden: BottlePhoto[] } {
  const vintageFile = vintage === null ? null : (vintage.filePath ?? vintage.thumbPath);
  const defaults: BottlePhoto[] = [
    ...[...own]
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder || a.id - b.id)
      .map(ownToBottle),
    ...(vintage !== null && vintageFile !== null ? [vintageToBottle(vintage, vintageFile)] : []),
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
      hidden: row.hidden && row.ref.kind !== "own",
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

function takeRef(list: readonly BottlePhoto[], ref: PhotoRef) {
  const key = refKey(ref);
  const index = list.findIndex((photo) => refKey(photo.ref) === key);
  return { index, photo: list[index] };
}

export function hide(
  shown: readonly BottlePhoto[],
  hidden: readonly BottlePhoto[],
  ref: PhotoRef,
): { shown: BottlePhoto[]; hidden: BottlePhoto[] } {
  const { index, photo } = takeRef(shown, ref);
  const keptShown = shown.map(copyPhoto);
  const keptHidden = hidden.map(copyPhoto);
  if (ref.kind === "own" || !photo) return { shown: keptShown, hidden: keptHidden };
  return {
    shown: keptShown.filter((_, i) => i !== index),
    hidden: [...keptHidden, copyPhoto(photo)],
  };
}

export function unhide(
  shown: readonly BottlePhoto[],
  hidden: readonly BottlePhoto[],
  ref: PhotoRef,
): { shown: BottlePhoto[]; hidden: BottlePhoto[] } {
  const { index, photo } = takeRef(hidden, ref);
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
): { order: PhotoRef[]; hidden: PhotoRef[] } {
  return {
    order: shown.map((photo) => ({ ...photo.ref })),
    hidden: hidden.flatMap((photo) => (photo.ref.kind === "own" ? [] : [{ ...photo.ref }])),
  };
}
