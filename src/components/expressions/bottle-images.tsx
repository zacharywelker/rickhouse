"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, GripVertical, Loader2, Star, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Grain } from "@/components/ui/grain";
import { cn } from "@/lib/utils";
import { seededRandom, seededRange } from "@/lib/seeded-random";
import { scallopRectClipPath } from "@/lib/scallop-edge";
import { setLabelPhotoFromBottleImageAction } from "@/app/(app)/expressions/photo-actions";
import { deleteBottleImageAction } from "@/app/(app)/bottles/actions";
import { saveBottlePhotoLayoutAction } from "@/app/(app)/bottles/photo-layout-actions";
import { hide, moveFirst, moveTo as moveInList, refKey, toLayout, unhide, type BottlePhoto } from "@/lib/bottles/photo-layout";
import type { ActionResult } from "@/lib/admin/types";

// A modern self-adhesive Forever stamp, not a water-activated one: a
// continuous die-cut wavy edge rather than round perforation holes, a
// thin frame right against the photo, and more white margin at the
// bottom than the other three sides.
const STAMP_MARGIN_X = 9;
const STAMP_MARGIN_TOP = 9;
const STAMP_MARGIN_BOTTOM = 16;

/**
 * A bottle's photos: its own and its label's, in the order the person chose (the first is the hero), and the label photos it hides.
 * A label photo can be hidden for this bottle but not deleted here; an own photo can be deleted but not hidden.
 */
export function BottleImages({
  bottleId,
  shown,
  hidden,
  heroKey,
  initialError = null,
}: {
  bottleId: number;
  shown: BottlePhoto[];
  hidden: BottlePhoto[];
  /** `refKey` of the shown photo that is the bottle's hero; null when its card shows something that is not in the list (its vintage's photo). */
  heroKey: string | null;
  /** Said on arrival, as when the add page saved the bottle but not its photos. */
  initialError?: string | null;
}) {
  const router = useRouter();
  const [order, setOrder] = React.useState(shown);
  const [hiddenList, setHiddenList] = React.useState(hidden);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);
  const [dragging, setDragging] = React.useState<number | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  // A change shows at once; a refresh (an upload, a delete) brings new
  // `shown` and `hidden` and those win.
  const [prevShown, setPrevShown] = React.useState(shown);
  const [prevHidden, setPrevHidden] = React.useState(hidden);
  if (shown !== prevShown || hidden !== prevHidden) {
    setPrevShown(shown);
    setPrevHidden(hidden);
    setOrder(shown);
    setHiddenList(hidden);
  }

  const [linking, setLinking] = React.useState(false);
  const [link, setLink] = React.useState("");

  async function upload(files: FileList | null, imageUrl?: string) {
    if ((!files || files.length === 0) && !imageUrl) return;
    const data = new FormData();
    for (const file of Array.from(files ?? [])) data.append("images", file);
    if (imageUrl) data.append("imageUrl", imageUrl);
    setBusy(true);
    setError(null);
    // A route handler, not a Server Action: with this app's auth middleware
    // matching every route, Next.js 15.5's Server Action body-cloning path
    // can silently drop multipart file data in production (the request still
    // completes with 200, just with an empty FormData on the other end). A
    // route handler reads the request body directly and doesn't hit that path.
    const response = await fetch(`/api/bottles/${bottleId}/images`, { method: "POST", body: data });
    const result: ActionResult = await response.json();
    setBusy(false);
    if (!result.ok) setError(result.error);
    else if (imageUrl) {
      setLink("");
      setLinking(false);
    }
    if (inputRef.current) inputRef.current.value = "";
    // Refresh explicitly rather than leaning on revalidation to land in time:
    // the new photo has to appear the moment the upload returns.
    router.refresh();
  }

  /** Shows the change at once and saves the whole layout; a refusal puts the list back and says so. */
  async function persist(nextShown: BottlePhoto[], nextHidden: BottlePhoto[]) {
    const before = { shown: order, hidden: hiddenList };
    setOrder(nextShown);
    setHiddenList(nextHidden);
    setError(null);
    const { order: refs, hidden: hiddenIds } = toLayout(nextShown, nextHidden);
    const result = await saveBottlePhotoLayoutAction(bottleId, refs, hiddenIds);
    if (!result.ok) {
      setOrder(before.shown);
      setHiddenList(before.hidden);
      setError(result.error);
      router.refresh();
    }
  }

  function moveTo(from: number, to: number) {
    const next = moveInList(order, from, to);
    if (next.every((photo, index) => refKey(photo.ref) === refKey(order[index]!.ref))) return;
    void persist(next, hiddenList);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl">Photos</h2>
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Add photos
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setLinking((on) => !on)} disabled={busy}>
          Add from a link
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Add photos"
          onChange={(e) => void upload(e.target.files)}
        />
      </div>

      {linking ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void upload(null, link.trim());
          }}
        >
          <div className="flex min-w-56 flex-1 flex-col gap-1.5">
            <Label htmlFor="photo-link">Link to a photo</Label>
            <Input
              id="photo-link"
              type="url"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              placeholder="https://example.com/bottle.jpg"
              autoComplete="off"
            />
          </div>
          <Button type="submit" size="sm" disabled={busy || link.trim() === ""}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Add
          </Button>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {order.length === 0 && hiddenList.length === 0 ? (
        <p className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No photos yet. The first one you add becomes the hero image.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {order.map((image, index) => {
            // Catalog shots (label/product photos, usually already cut out)
            // read as die-cut stickers — the photo's own silhouette, no
            // frame. Life photos (snapshots of the actual bottle) read as
            // postage stamps — white paper, a punched-hole border. Seeded
            // off the image id so the tilt is stable across visits.
            const own = image.ref.kind === "own";
            // The tilt is seeded off the photo, and own and label ids are separate numbers, so the kind is part of the seed.
            const rng = seededRandom(image.ref.id + (own ? 0 : 1_000_000));
            const rotateDeg = seededRange(rng, -6, 6);
            // A label photo is a sticker when it is a cutout and a stamp when it is not; an own photo follows its kind.
            const isSticker = own ? image.photoKind === "catalog" : image.isCutout === true;

            return (
              <li
                key={refKey(image.ref)}
                draggable
                onDragStart={() => setDragging(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging !== null) moveTo(dragging, index);
                  setDragging(null);
                }}
                onDragEnd={() => setDragging(null)}
                className={cn("group relative aspect-square", isSticker && "p-1", dragging === index && "opacity-50")}
                style={{
                  transform: `rotate(${rotateDeg.toFixed(2)}deg)`,
                  ...(isSticker
                    ? {}
                    : {
                        // `filter` renders its effect region and *then* gets
                        // clipped by this same element's own `clip-path` — a
                        // drop-shadow that's supposed to bleed past the
                        // scalloped silhouette gets sliced off by that exact
                        // silhouette and disappears entirely. Keeping the
                        // shadow filter here, on the unclipped li, and the
                        // clip-path one level down on the card itself, lets
                        // the shadow trace the clipped shape without being
                        // clipped along with it.
                        filter:
                          // Light from 315° (upper-left) casts the shadow
                          // toward the opposite corner — equal x/y offset.
                          "drop-shadow(1px 1px 0.5px rgb(23 23 23 / 0.18))",
                      }),
                }}
              >
                {isSticker ? (
                  <Image
                    src={`/api/images/${image.thumbPath ?? image.filePath}`}
                    alt=""
                    width={480}
                    height={480}
                    unoptimized
                    className="size-full object-contain p-2 [filter:drop-shadow(0_3px_3px_rgb(0_0_0_/_0.35))]"
                  />
                ) : (
                  <div
                    className="relative size-full"
                    style={{
                      backgroundColor: "var(--color-paper)",
                      padding: `${STAMP_MARGIN_TOP}px ${STAMP_MARGIN_X}px ${STAMP_MARGIN_BOTTOM}px`,
                      clipPath: scallopRectClipPath(),
                    }}
                  >
                    {/* Paper fiber across the whole card. */}
                    <Grain opacity={0.11} />
                    <div
                      className="relative size-full overflow-hidden shadow-[inset_0_1px_3px_rgb(0_0_0_/_0.35)]"
                      style={{ border: "1px solid rgb(0 0 0 / 0.18)" }}
                    >
                      <Image
                        src={`/api/images/${image.thumbPath ?? image.filePath}`}
                        alt=""
                        width={480}
                        height={480}
                        unoptimized
                        className="size-full object-cover"
                      />
                      {/* A little vignette + print grain so the photo itself
                          doesn't read as a flat, evenly-lit render. */}
                      <div className="pointer-events-none absolute inset-0 [background:radial-gradient(ellipse_at_center,transparent_55%,rgb(0_0_0_/_0.18)_100%)]" />
                      <Grain opacity={0.08} />
                    </div>
                  </div>
                )}

                {refKey(image.ref) === heroKey ? (
                  <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
                    Hero
                  </span>
                ) : null}
                {own ? null : (
                  <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] uppercase tracking-wide text-white">
                    label
                  </span>
                )}

                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-black/60 p-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                  <span className="pl-1 text-white/70" aria-hidden="true">
                    <GripVertical className="size-4" />
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="size-7 p-0 text-white hover:bg-white/20"
                      onClick={() => void persist(moveFirst(order, image.ref), hiddenList)}
                      disabled={refKey(image.ref) === heroKey}
                      aria-label="Make hero photo"
                      title="Make hero photo"
                    >
                      <Star className={cn("size-4", refKey(image.ref) === heroKey && "fill-current")} />
                    </Button>
                    {own ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-7 p-0 text-white hover:bg-white/20"
                          onClick={() => void setLabelPhotoFromBottleImageAction(image.ref.id).then(() => router.refresh())}
                          aria-label="Use as label photo"
                          title="Use as label photo"
                        >
                          <Tag className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-7 p-0 text-white hover:bg-white/20"
                          onClick={() => void deleteBottleImageAction(image.ref.id).then(() => router.refresh())}
                          aria-label="Delete photo"
                          title="Delete photo"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-7 p-0 text-white hover:bg-white/20"
                        onClick={() => {
                          const next = hide(order, hiddenList, image.ref.id);
                          void persist(next.shown, next.hidden);
                        }}
                        aria-label="Hide for this bottle"
                        title="Hide for this bottle"
                      >
                        <EyeOff className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hiddenList.length > 0 ? (
        <section aria-label="Hidden photos" className="flex flex-col gap-2 border-t border-border pt-3">
          <h3 className="text-sm text-muted-foreground">Hidden for this bottle ({hiddenList.length})</h3>
          <ul className="flex flex-wrap gap-3">
            {hiddenList.map((photo) => (
              <li key={refKey(photo.ref)} className="flex w-[72px] flex-col gap-1" data-photo-ref={refKey(photo.ref)}>
                <div className="relative size-[72px] border border-foreground/20 bg-muted/30 opacity-60">
                  <Image src={`/api/images/${photo.thumbPath ?? photo.filePath}`} alt="" fill unoptimized className="object-contain p-1" />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = unhide(order, hiddenList, photo.ref.id);
                    void persist(next.shown, next.hidden);
                  }}
                  aria-label="Show this photo again"
                  className="inline-flex items-center gap-1 text-xs underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Eye className="size-3" aria-hidden="true" />
                  Show
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
