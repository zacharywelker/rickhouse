"use client";

import { useState, type ReactNode } from "react";
import { PhotoPlate } from "@/components/bottles/photo-plate";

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
  return (
    <section className="fg-gallery" aria-label="Photos">
      <div
        className="fg-photo"
        role="img"
        aria-label={selected?.caption || title}
      >
        {selected ? (
          <PhotoPlate
            key={selected.key}
            category={category}
            path={selected.thumbPath ?? selected.filePath}
            isCutout={selected.isCutout}
          />
        ) : (
          <span>No photo yet</span>
        )}
      </div>
      {photos.length > 1 ? (
        <div className="fg-thumbnails" aria-label="Choose a photo">
          {photos.map((p, i) => (
            <button
              key={p.key}
              type="button"
              className="fg-thumbnail"
              aria-label={`Show photo ${i + 1}${p.caption ? `: ${p.caption}` : ""}`}
              aria-pressed={p.key === selected?.key}
              onClick={() => setSelectedKey(p.key)}
            >
              <PhotoPlate
                category={category}
                path={p.thumbPath ?? p.filePath}
                isCutout={p.isCutout}
              />
            </button>
          ))}
        </div>
      ) : null}
      {children ? <div className="fg-gallery-controls">{children}</div> : null}
    </section>
  );
}
