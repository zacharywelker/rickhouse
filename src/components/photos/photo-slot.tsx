"use client";

import * as React from "react";
import Image from "next/image";
import { Eye, EyeOff, X } from "lucide-react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";
import { addPhoto, heroWouldChange, hidePhoto, isInherited, makeHero, removePhoto, setAttach, showPhoto, visiblePhotos, type SlotPhoto } from "@/lib/photos/photo-slot-model";
import { classifyText, imageFiles, isTypingTarget, newPhotoId } from "@/lib/photos/photo-slot-input";

const NOT_A_LINK = "That does not look like a link.";
const NOT_AN_IMAGE = "The file is not an image.";
const COULD_NOT_DOWNLOAD = "Could not download the link.";

/** A fact about the browser, read where there is one: the server and the first render say false, so nothing mismatches. */
function useBrowser(read: () => boolean): boolean {
  return React.useSyncExternalStore(() => () => {}, read, () => false);
}

/**
 * The one photo slot of the Add bottle page (design record, section 11.1): a framed "+ Photo" box in the category's colour with
 * "Ctrl+V to paste" under it. A photo comes in by pasting (⌘V / Ctrl+V, ignored while a field has the cursor), dropping a file,
 * clicking to choose one, or the right-click menu. A pasted link is checked on the server and kept until Save (the stage route),
 * so what shows here is what is stored. The first photo fills the frame; the others are thumbnails, each tagged label or bottle.
 * Right-click a photo to move it to the label or the bottle, set it as the hero, hide it for this bottle, or remove it. On a chosen label the slot
 * also lists the label's own photos: those can be hidden for this bottle (and shown again), never removed.
 */
export function PhotoSlot({
  value,
  onChange,
  newLabel,
  frame,
  onCheckingChange,
  editing,
  bottleOpen,
  labelReadOnly,
}: {
  value: SlotPhoto[];
  /** Like a `setState`: it is given the list as it is when the change lands, which a link that finishes later needs. */
  onChange: (update: (previous: SlotPhoto[]) => SlotPhoto[]) => void;
  newLabel: boolean;
  /** The category's colour; the words on the frame are white on a dark one. */
  frame: { hex: string; dark: boolean };
  /** Whether a pasted link is still being checked, so the page can hold Save until it lands (a photo added after Save would be left behind). */
  onCheckingChange?: (checking: boolean) => void;
  /** The sheet is editing a stored bottle or label: its stored photos can then move, and be removed. Off on the Add page. */
  editing?: boolean;
  /** Editing only: false on the label page with no bottle, where there is no bottle to move a photo to or hide it for. */
  bottleOpen?: boolean;
  /** A bottle is moving to this label (read-only): label photos cannot be moved or removed, and hero, hide and show wait for the save, which writes none of them. */
  labelReadOnly?: boolean;
}) {
  const [warning, setWarning] = React.useState<string | null>(null);
  const [checking, setChecking] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const [menuFor, setMenuFor] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  const ctx = React.useMemo(() => ({ newLabel, editing, bottleOpen }), [newLabel, editing, bottleOpen]);
  // A link checked for a label that has since been left (back to search, another label chosen) must not land in the next slot:
  // when this slot goes, its pending answers are dropped.
  const alive = React.useRef(false);
  React.useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const reportChecking = React.useRef(onCheckingChange);
  React.useEffect(() => { reportChecking.current = onCheckingChange; });
  React.useEffect(() => {
    reportChecking.current?.(checking > 0);
    return () => reportChecking.current?.(false);
  }, [checking]);
  const mac = useBrowser(() => /mac|iphone|ipad/i.test(navigator.platform));
  // The async Clipboard API needs a secure context (https or localhost) and, in some browsers, a permission.
  const canReadClipboard = useBrowser(() => window.isSecureContext && typeof navigator.clipboard?.read === "function");

  // Preview addresses made for files are released when the photo leaves the list, and all of them when the slot goes.
  const made = React.useRef(new Set<string>());
  React.useEffect(() => {
    const live = new Set(value.map((photo) => photo.previewUrl));
    for (const url of made.current) if (!live.has(url)) { URL.revokeObjectURL(url); made.current.delete(url); }
  }, [value]);
  React.useEffect(() => () => { for (const url of made.current) URL.revokeObjectURL(url); }, []);

  const addFiles = React.useCallback((files: File[]) => {
    const images = imageFiles(files);
    if (images.length === 0) { if (files.length > 0) setWarning(NOT_AN_IMAGE); return; }
    setWarning(null);
    const added = images.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      made.current.add(previewUrl);
      return { id: newPhotoId(), source: { kind: "file" as const, file }, previewUrl };
    });
    onChange((previous) => added.reduce((list, photo) => addPhoto(list, photo, ctx), previous));
  }, [onChange, ctx]);

  const addLink = React.useCallback(async (url: string) => {
    setWarning(null);
    setChecking((n) => n + 1);
    try {
      const response = await fetch("/api/photos/stage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
      const answer = (await response.json()) as { ok: true; token: string; previewUrl: string } | { ok: false; warning: string };
      if (!alive.current) return;
      if (answer.ok) onChange((previous) => addPhoto(previous, { id: newPhotoId(), source: { kind: "staged", token: answer.token, url }, previewUrl: answer.previewUrl }, ctx));
      else setWarning(answer.warning);
    } catch {
      if (alive.current) setWarning(COULD_NOT_DOWNLOAD);
    } finally {
      if (alive.current) setChecking((n) => n - 1);
    }
  }, [onChange, ctx]);

  /** Pasted or dropped text: a link is checked, other text says it is not one, and nothing at all is ignored. */
  const takeText = React.useCallback((text: string) => {
    const found = classifyText(text);
    if (found.kind === "link") void addLink(found.url);
    else if (found.kind === "text") setWarning(NOT_A_LINK);
  }, [addLink]);

  // ⌘V / Ctrl+V anywhere on the page, except while a field has the cursor (pasting into Brand or Name never touches the photo).
  React.useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isTypingTarget(event.target as Element | null)) return;
      const data = event.clipboardData;
      if (!data) return;
      const files = imageFiles(data.files);
      if (files.length > 0) { event.preventDefault(); addFiles(files); return; }
      const text = data.getData("text/plain");
      if (text.trim() === "") return;
      event.preventDefault();
      takeText(text);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [addFiles, takeText]);

  /** Right-click, then Paste: the async Clipboard API, where the browser has it. */
  const pasteFromMenu = React.useCallback(async () => {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      let text = "";
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (imageType) files.push(new File([await item.getType(imageType)], "pasted-image", { type: imageType }));
        else if (item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
      }
      if (files.length > 0) addFiles(files);
      else if (text.trim() === "") setWarning("There is nothing on the clipboard to paste.");
      else takeText(text);
    } catch {
      setWarning(`The browser did not allow pasting. Press ${mac ? "⌘V" : "Ctrl+V"} instead.`);
    }
  }, [addFiles, takeText, mac]);

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) { addFiles(files); return; }
    takeText(event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain"));
  };

  const visible = visiblePhotos(value);
  const hiddenPhotos = value.filter((photo) => photo.hidden === true);
  const hero = visible[0];
  const menuPhoto = value.find((photo) => photo.id === menuFor);
  const pasteKey = mac ? "⌘V" : "Ctrl+V";
  const tag = (photo: SlotPhoto) => (photo.hidden ? "HIDDEN" : photo.attach === "label" ? "LABEL" : "BOTTLE");
  // A stored photo (the label's, or one of this bottle's) moves and goes only while editing; one added on this page always can.
  const isStored = (photo: SlotPhoto) => isInherited(photo) || photo.source.kind === "bottleImage";
  const canMove = (photo: SlotPhoto) => (!isStored(photo) || editing === true) && !(editing && bottleOpen === false);
  const canHide = (photo: SlotPhoto) => isInherited(photo) && photo.attach === "label" && bottleOpen !== false;
  const canRemove = (photo: SlotPhoto) => !isStored(photo) || editing === true;
  // While a bottle moves, nothing is saved for hero, hide or order: they wait for the save.
  const frozen = labelReadOnly === true;
  const AFTER_MOVE = "Available after you save the move";
  const touchesLabel = (photo: SlotPhoto) => labelReadOnly === true && photo.attach === "label";

  const remove = (photo: SlotPhoto, index: number) =>
    canHide(photo) ? (
      <button
        type="button" aria-label={`Hide photo ${index + 1} for this bottle`}
        disabled={frozen} title={frozen ? AFTER_MOVE : undefined}
        onClick={(event) => { event.stopPropagation(); onChange((previous) => hidePhoto(previous, photo.id)); }}
        className="absolute right-0.5 top-0.5 z-10 bg-background/90 p-0.5 text-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <EyeOff className="size-3" aria-hidden="true" />
      </button>
    ) : (
      !canRemove(photo) || touchesLabel(photo) ? null : <button
        type="button" aria-label={`Remove photo ${index + 1}`}
        onClick={(event) => { event.stopPropagation(); onChange((previous) => removePhoto(previous, photo.id, ctx)); setWarning(null); }}
        className="absolute right-0.5 top-0.5 z-10 bg-background/90 p-0.5 text-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    );

  return (
    <div className="flex w-full flex-col items-start gap-1.5" style={{ "--photo-frame": frame.hex, "--photo-ink": frame.dark ? "#ffffff" : "#171717" } as React.CSSProperties}>
      <ContextMenu onOpenChange={(open) => { if (!open) setMenuFor(null); }}>
        <ContextMenuTrigger asChild>
          <div
            className="flex w-full flex-col items-start gap-1.5"
            onContextMenuCapture={(event) => setMenuFor((event.target as HTMLElement).closest<HTMLElement>("[data-photo-id]")?.dataset.photoId ?? null)}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className="relative" data-photo-id={hero?.id}>
              <button
                type="button" onClick={() => fileInput.current?.click()} aria-label={hero ? "Add another photo" : "Add photo"}
                style={{ backgroundColor: "var(--photo-frame, #FC9350)", color: "var(--photo-ink, #171717)" }}
                className={cn("relative flex h-[134px] w-[100px] flex-col items-center justify-center overflow-hidden border border-foreground p-1.5 text-center text-[11px] shadow-[2px_2px_0_rgba(20,33,61,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", dragging && "ring-2 ring-ring")}
              >
                {hero ? (
                  <>
                    <Image src={hero.previewUrl} alt="First photo" fill unoptimized className="object-contain p-1" />
                    <span className="absolute bottom-0 left-0 bg-foreground px-1.5 py-0.5 text-[9px] tracking-wide text-background">{tag(hero)}</span>
                  </>
                ) : (
                  <><span className="text-2xl leading-none">+</span><span>Photo</span></>
                )}
              </button>
              {hero ? remove(hero, 0) : null}
            </div>

            {visible.length > 0 ? (
              <ul className="flex w-full flex-wrap gap-1.5" aria-label="More photos">
                {visible.slice(1).map((photo, i) => (
                  <li key={photo.id} data-photo-id={photo.id} className="relative size-[46px] border border-foreground bg-card">
                    <Image src={photo.previewUrl} alt={`Photo ${i + 2}`} fill unoptimized className="object-contain p-0.5" />
                    <span className="absolute bottom-0 left-0 right-0 bg-foreground text-center text-[8px] leading-[11px] tracking-wide text-background">{tag(photo)}</span>
                    {remove(photo, i + 1)}
                  </li>
                ))}
                <li>
                  <button type="button" aria-label="Add another photo" onClick={() => fileInput.current?.click()} className="flex size-[46px] items-center justify-center border border-dashed border-foreground text-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">+</button>
                </li>
              </ul>
            ) : null}

            {hiddenPhotos.length > 0 ? (
              <section aria-label="Hidden photos" className="flex w-full flex-col gap-1 border-t border-border pt-1.5">
                <h4 className="text-[10px] text-muted-foreground">Hidden for this bottle ({hiddenPhotos.length})</h4>
                <ul className="flex w-full flex-wrap gap-1.5">
                  {hiddenPhotos.map((photo, n) => (
                    <li key={photo.id} data-photo-id={photo.id} className="flex w-[46px] flex-col gap-0.5">
                      <div className="relative size-[46px] border border-foreground bg-card">
                        <Image src={photo.previewUrl} alt={`Hidden photo ${n + 1}`} fill unoptimized className="object-contain p-0.5 opacity-60" />
                        <span className="absolute bottom-0 left-0 right-0 bg-foreground text-center text-[8px] leading-[11px] tracking-wide text-background">{tag(photo)}</span>
                      </div>
                      <button
                        type="button" aria-label={`Hidden photo ${n + 1}, show again`}
                        onClick={() => onChange((previous) => showPhoto(previous, photo.id))}
                        disabled={frozen} title={frozen ? AFTER_MOVE : undefined}
                        className="disabled:opacity-50 inline-flex items-center gap-0.5 text-[10px] underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Eye className="size-2.5" aria-hidden="true" />Show
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <input
              ref={fileInput} type="file" accept="image/*" multiple className="sr-only" aria-label="Photo files"
              onChange={(event) => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }}
            />
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuPhoto ? (
            <>
              {menuPhoto.hidden ? (
                <ContextMenuItem disabled={frozen} title={frozen ? AFTER_MOVE : undefined} onSelect={() => onChange((previous) => showPhoto(previous, menuPhoto.id))}>Show again</ContextMenuItem>
              ) : (
                <>
                  <ContextMenuItem disabled={frozen || !heroWouldChange(visible, menuPhoto.id)} title={frozen ? AFTER_MOVE : undefined} onSelect={() => onChange((previous) => makeHero(previous, menuPhoto.id))}>Set as hero photo</ContextMenuItem>
                  {canMove(menuPhoto) ? (
                    <ContextMenuItem
                      disabled={touchesLabel(menuPhoto) || (menuPhoto.attach === "bottle" && labelReadOnly === true)}
                      onSelect={() => onChange((previous) => setAttach(previous, menuPhoto.id, menuPhoto.attach === "label" ? "bottle" : "label", ctx))}
                    >{menuPhoto.attach === "label" ? "To bottle" : "To label"}</ContextMenuItem>
                  ) : null}
                  {canHide(menuPhoto) && menuPhoto.attach === "label" ? (
                    <ContextMenuItem danger disabled={frozen} title={frozen ? AFTER_MOVE : undefined} onSelect={() => onChange((previous) => hidePhoto(previous, menuPhoto.id))}>Hide for this bottle</ContextMenuItem>
                  ) : null}
                  {canRemove(menuPhoto) ? (
                    <ContextMenuItem danger disabled={touchesLabel(menuPhoto)} onSelect={() => { onChange((previous) => removePhoto(previous, menuPhoto.id, ctx)); setWarning(null); }}>Remove</ContextMenuItem>
                  ) : null}
                </>
              )}
              <ContextMenuSeparator />
            </>
          ) : null}
          {canReadClipboard
            ? <ContextMenuItem onSelect={() => void pasteFromMenu()}>Paste link or image</ContextMenuItem>
            : <ContextMenuItem disabled>{`To paste, press ${pasteKey}`}</ContextMenuItem>}
        </ContextMenuContent>
      </ContextMenu>

      <p className="text-[10px] leading-tight text-muted-foreground">{checking > 0 ? "Checking the link…" : `${pasteKey} to paste`}</p>
      {warning ? <p role="alert" className="max-w-[260px] text-[11px] leading-tight text-destructive">{warning}</p> : null}
    </div>
  );
}
