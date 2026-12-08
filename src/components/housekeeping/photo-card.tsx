"use client";

import * as React from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { undoBarrelPhotoAction, undoPhotoAction } from "@/app/(app)/housekeeping/photo-actions";
import { LabelPhotoControls, type LabelPhotoControlsHandle } from "@/components/expressions/label-photo-controls";
import { useSavedCount } from "@/components/housekeeping/saved-count";
import { Polaroid } from "@/components/ui/polaroid";
import type { MissingPhoto } from "@/lib/housekeeping/photo-queries";
import type { ActionResult } from "@/lib/admin/types";
import { cn } from "@/lib/utils";

/** The first image among pasted or dropped files, or null: a PDF, text or nothing is never sent. */
export function firstImage(files: FileList | File[] | null | undefined): File | null {
  return Array.from(files ?? []).find((file) => file.type.startsWith("image/")) ?? null;
}

const NOT_AN_IMAGE = "That needs to be an image.";

/**
 * One label, barrel or vintage that has no photo: the app's instant-photo frame with the same controls as the label
 * page. Click the card and paste a copied image, or drop a file on it. After a save the card stays put, so the page
 * does not shift under the next photo.
 */
export function PhotoCard({ item }: { item: MissingPhoto }) {
  const controls = React.useRef<LabelPhotoControlsHandle>(null);
  // What was just saved, so the card can show it behind the check and take it back.
  const [saved, setSaved] = React.useState<Extract<ActionResult, { ok: true }> | null>(null);
  const [undoing, setUndoing] = React.useState(false);
  const done = saved !== null;
  const [notice, setNotice] = React.useState<string | null>(null);
  const { markSaved, unmarkSaved } = useSavedCount();

  function take(files: FileList | null | undefined) {
    if (!files || files.length === 0) return;
    const image = firstImage(files);
    if (!image) {
      setNotice(NOT_AN_IMAGE);
      return;
    }
    setNotice(null);
    controls.current?.uploadFile(image);
  }

  const { target } = item;

  async function undo() {
    if (!saved || undoing) return;
    setUndoing(true);
    try {
      const thumb = saved.photoThumb;
      const result =
        target.kind === "barrel"
          ? saved.imageId === undefined
            ? ({ ok: false, error: "That photo can't be undone from here." } as const)
            : await undoBarrelPhotoAction(saved.imageId, saved.labelCopyThumb)
          : !thumb
            ? ({ ok: false, error: "That photo can't be undone from here." } as const)
            : await undoPhotoAction(target.kind === "vintage" ? { kind: "vintage", vintageId: target.vintageId } : { kind: "label", expressionId: target.expressionId }, thumb);
      if (!result.ok) {
        setNotice(result.error);
        return;
      }
      setNotice(null);
      setSaved(null);
      unmarkSaved();
    } catch {
      // A rejected request (offline, a server error) leaves the card as it was, with Undo ready to try again.
      setNotice("Undo did not go through. Try again.");
    } finally {
      setUndoing(false);
    }
  }
  return (
    <div
      role="group"
      aria-label={`${item.name}: click here, then paste or drop a photo`}
      tabIndex={0}
      className={cn(
        "flex min-w-0 flex-col gap-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background",
        
      )}
      onPaste={(event) => {
        // Pasting into the link box is for the link box.
        if ((event.target as HTMLElement).closest("input, textarea")) return;
        if (event.clipboardData.files.length === 0) return;
        event.preventDefault();
        take(event.clipboardData.files);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        take(event.dataTransfer.files);
      }}
    >
      <Polaroid seed={item.seed} className={saved?.photoThumb && saved.photoIsCutout === false ? "photo-on-paper" : undefined}>
        {done ? (
          <>
            {saved.photoThumb ? (
              <Image src={`/api/images/${saved.photoThumb}`} alt={`New photo of ${item.name}`} fill unoptimized className="object-contain" />
            ) : null}
            <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-success text-white shadow">
              <Check className="size-4" aria-hidden />
            </span>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No photo yet</p>
        )}
      </Polaroid>
      <div className="flex flex-col gap-0.5">
        <p className="break-words font-semibold leading-snug">{item.name}</p>
        <p className="text-xs text-muted-foreground">{item.meta}</p>
      </div>
      {done ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-sm text-success">
            Photo added.
          </p>
          <Button type="button" variant="ghost" size="sm" disabled={undoing} onClick={() => void undo()}>
            Undo
          </Button>
          {notice ? (
            <p role="alert" className="w-full text-sm text-destructive">
              {notice}
            </p>
          ) : null}
        </div>
      ) : (
        <>
          <LabelPhotoControls
            ref={controls}
            hasPhoto={false}
            housekeeping
            refreshOnSave={false}
            onSaved={(result) => {
              setSaved(result);
              markSaved();
            }}
            {...(target.kind === "barrel"
              ? { bottleId: target.bottleId }
              : target.kind === "vintage"
                ? { expressionId: target.expressionId, releaseId: target.vintageId }
                : { expressionId: target.expressionId })}
          />
          {notice ? (
            <p role="alert" className="text-sm text-destructive">
              {notice}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
