"use client";

import * as React from "react";
import { PhotoPlate } from "@/components/bottles/photo-plate";
import { useRouter } from "next/navigation";
import { removeLabelPhotoAction, setLabelHeroAction } from "@/app/(app)/expressions/photo-actions";
import { galleryAfter, type GalleryAction } from "@/lib/expressions/label-gallery-model";

export type GalleryPhoto = { id: number; filePath: string; thumbPath: string | null; isCutout: boolean | null; isHero: boolean };

/**
 * A label's photos, one of them the hero, as a strip of thumbnails under the large photo. It only shows when the label has more than
 * one: a single photo is the large one, and its Remove button is in the controls below. The page remounts it (by key) when the
 * saved photos change, so it holds only what the person has just done until the server confirms.
 */
export function LabelGallery({ expressionId, category, photos, showSingle = false }: { expressionId: number; category: string; photos: GalleryPhoto[]; showSingle?: boolean }) {
  const router = useRouter();
  const [shown, setShown] = React.useState(photos);
  const [message, setMessage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function act(action: GalleryAction) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setShown((previous) => galleryAfter(previous, action));
    const result = action.kind === "hero" ? await setLabelHeroAction(expressionId, action.id) : await removeLabelPhotoAction(expressionId, action.id);
    setBusy(false);
    if (!result.ok) {
      setShown(photos);
      setMessage(result.error);
    }
    router.refresh();
  }

  if (shown.length === 0 || (!showSingle && shown.length < 2)) return message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null;
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label="Label photos" className="flex flex-wrap gap-3">
        {shown.map((photo, index) => (
          <li key={photo.id} className="flex w-[72px] flex-col gap-1" data-photo-id={photo.id}>
            <div className="relative h-24 w-[72px] overflow-hidden border border-foreground" role="img" aria-label={`Photo ${index + 1}`}>
              <PhotoPlate category={category} path={photo.thumbPath ?? photo.filePath} isCutout={photo.isCutout} mat="p-1" />
              {photo.isHero ? (
                <span className="absolute bottom-0 left-0 bg-foreground px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-background">Hero</span>
              ) : null}
            </div>
            <div className="flex flex-col items-start gap-0.5 whitespace-nowrap text-xs">
              {photo.isHero ? null : (
                <button type="button" disabled={busy} aria-label={`Make photo ${index + 1} the hero`} onClick={() => void act({ kind: "hero", id: photo.id })} className="underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                  Make hero
                </button>
              )}
              <button type="button" disabled={busy} aria-label={`Remove photo ${index + 1}`} onClick={() => void act({ kind: "remove", id: photo.id })} className="text-muted-foreground underline underline-offset-2 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
      {message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null}
    </div>
  );
}
