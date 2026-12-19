"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PhotoPlate } from "@/components/bottles/photo-plate";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export type GuidePhoto = {
  key: string;
  filePath: string;
  thumbPath: string | null;
  isCutout: boolean | null;
  caption?: string | null;
};

/** Selection is for reading only; it does not change the saved hero or photo order. */
export function GuideGallery({
  photos,
  category,
  title,
  children,
}: {
  photos: GuidePhoto[];
  category: string;
  title: string;
  children?: ReactNode;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = photos.find((p) => p.key === selectedKey) ?? photos[0];
  const reel = useRef<HTMLDivElement>(null);
  // Which way the reel can still go, from its scroll position, not from whether it overflows.
  const [more, setMore] = useState({ before: false, after: false });
  const measure = useCallback(() => {
    const el = reel.current;
    if (!el) return;
    setMore({ before: el.scrollLeft > 1, after: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
  }, []);
  useEffect(() => {
    measure();
    const el = reel.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, photos.length]);
  const scrollReel = (direction: -1 | 1) =>
    reel.current?.scrollBy({
      left: direction * reel.current.clientWidth * 0.8,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });

  const plate = selected ? (
    <PhotoPlate key={selected.key} category={category} path={selected.thumbPath ?? selected.filePath} isCutout={selected.isCutout} />
  ) : null;
  return (
    <section className="fg-gallery" aria-label="Photos">
      {selected ? (
        <Dialog>
          <DialogTrigger asChild>
            <button type="button" className="fg-photo fg-photo-open" aria-label={`${selected.caption || title}: open full size`}>
              {plate}
            </button>
          </DialogTrigger>
          <DialogContent className="max-w-4xl" aria-describedby={undefined}>
            <DialogTitle className="sr-only">{selected.caption || title}</DialogTitle>
            <div className="flex items-center justify-center overflow-auto p-4">
              <Image
                src={`/api/images/${selected.filePath}`}
                alt={selected.caption || title}
                width={1600}
                height={1600}
                unoptimized
                className="h-auto max-h-[85dvh] w-auto max-w-full object-contain"
              />
            </div>
          </DialogContent>
        </Dialog>
      ) : (
        <div className="fg-photo" role="img" aria-label={title}>
          <span>No photo yet</span>
        </div>
      )}
      {photos.length > 1 ? (
        <div className="fg-reel">
          {more.before ? (
            <button type="button" className="fg-reel-arrow fg-reel-before" aria-label="Scroll photos back" onClick={() => scrollReel(-1)}>
              <ChevronLeft className="size-3.5" aria-hidden />
            </button>
          ) : null}
          <div ref={reel} className="fg-thumbnails" role="group" aria-label="Choose a photo" onScroll={measure}>
            {photos.map((p, i) => (
              <button
                key={p.key}
                type="button"
                className="fg-thumbnail"
                aria-label={`Show photo ${i + 1}${p.caption ? `: ${p.caption}` : ""}`}
                aria-pressed={p.key === selected?.key}
                onClick={() => setSelectedKey(p.key)}
              >
                <PhotoPlate category={category} path={p.thumbPath ?? p.filePath} isCutout={p.isCutout} />
              </button>
            ))}
          </div>
          {more.after ? (
            <button type="button" className="fg-reel-arrow fg-reel-after" aria-label="Scroll photos forward" onClick={() => scrollReel(1)}>
              <ChevronRight className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
      {children ? <div className="fg-gallery-controls">{children}</div> : null}
    </section>
  );
}
