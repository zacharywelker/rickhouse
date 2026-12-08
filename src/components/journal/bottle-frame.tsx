"use client";

import Image from "next/image";
import { useState } from "react";
import type { FieldGroup } from "@/db/schema";
import { categoryColorVar } from "@/lib/bottles/category-color";
import { cn } from "@/lib/utils";
import { addFailure, failedOf, frameMode, type Failures } from "./frame-mode";

/** The darker floor a standing bottle's tile sits on (the Collection gallery's plate, bottle-gallery.tsx). */
const FLOOR = "absolute inset-x-0 bottom-0 h-[24%] border-t border-foreground bg-[color-mix(in_srgb,var(--c)_78%,var(--foreground))]";

/**
 * The framed bottle every part of the Journal draws: category-colored frame, ink hairline, 3:4. With a photo it shows the WHOLE bottle the way
 * the Collection does: a cutout's baked tile (bottle and floor shadow, `bottles/tiles/` beside the thumbnail) over the floor strip; any other photo
 * is contained (never cropped) on the colored mat. With no photo, a bottle shape. The width comes from `className`.
 * CSS from the mock's `.frame` rules (journal-interactive-final.html lines ~23-30).
 */
export function BottleFrame({ group, thumbPath, isCutout, className, testId }: {
  group: FieldGroup | string;
  thumbPath: string | null;
  /** Whether the photo is a cutout (null: not yet known, drawn as one); only a cutout gets a tile. */
  isCutout: boolean | null;
  className: string;
  testId: string;
}) {
  const [failures, setFailures] = useState<Failures>({ photo: null, paths: [] });
  const fail = (path: string) => setFailures((previous) => addFailure(previous, thumbPath, path));
  const failed = failedOf(failures, thumbPath);
  const { mode, tile } = frameMode(thumbPath, isCutout, failed);
  return (
    <div
      data-testid={testId}
      data-photo={mode}
      aria-hidden="true"
      style={{ "--c": categoryColorVar(group as FieldGroup) } as React.CSSProperties}
      className={cn("relative aspect-[3/4] overflow-hidden rounded-[4px] border border-foreground bg-[var(--c)] shadow-[2px_2px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]", className)}
    >
      {mode === "tile" ? (
        <>
          <span className={FLOOR} />
          <Image
            src={`/api/images/${tile}`} alt="" fill unoptimized data-testid={`${testId}-img`} className="object-fill"
            // An error that fired before hydration is gone: look at the element once it mounts.
            ref={(img) => { if (img?.complete && img.naturalWidth === 0) fail(tile!); }}
            onError={() => fail(tile!)}
          />
        </>
      ) : mode === "contain" ? (
        <div className="absolute inset-[5%]">
          <Image
            src={`/api/images/${thumbPath}`} alt="" fill unoptimized data-testid={`${testId}-img`} className="object-contain"
            ref={(img) => { if (img?.complete && img.naturalWidth === 0) fail(thumbPath!); }}
            onError={() => fail(thumbPath!)}
          />
        </div>
      ) : (
        <>
          <span className="absolute inset-x-0 bottom-0 h-1/5 bg-[color-mix(in_srgb,var(--c)_68%,var(--foreground))]" />
          <svg viewBox="0 0 60 100" className="absolute bottom-[11%] left-1/2 h-[68%] -translate-x-1/2 fill-[color-mix(in_srgb,var(--c)_50%,var(--foreground))]">
            <path d="M24 0h12v9c0 6 4 8 6 14 2 5 2 10 2 16v55a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V39c0-6 0-11 2-16 2-6 6-8 6-14z" />
            <rect x="19" y="46" width="22" height="26" rx="1" className="fill-background opacity-90" />
          </svg>
        </>
      )}
    </div>
  );
}
