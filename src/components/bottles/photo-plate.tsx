"use client";

import * as React from "react";
import Image from "next/image";
import { categoryColor } from "@/lib/bottles/category-palette";

/** What the floor is darkened with. Fixed, so the floor is a darker shade of its wall in either theme. */
const FLOOR_INK = "#14213D";

/**
 * A cutout standing on the floor. The server bakes the bottle, its cleaned edge and its floor
 * shadow into one tile the size of the slot, so this is a single plain image. A photo with no
 * tile (one the server never called a cutout) falls back to the thumbnail, bottom-aligned.
 */
function CutoutPhoto({ thumbPath }: { thumbPath: string }) {
  const [noTile, setNoTile] = React.useState(false);
  const tile = thumbPath.includes("/thumbs/") ? thumbPath.replace("/thumbs/", "/tiles/") : null;
  if (tile && !noTile) {
    return <Image src={`/api/images/${tile}`} alt="" fill unoptimized className="object-fill" onError={() => setNoTile(true)} />;
  }
  return (
    <div className="absolute inset-x-1.5 bottom-[7%] top-[9%]">
      <Image src={`/api/images/${thumbPath}`} alt="" fill unoptimized className="object-contain object-bottom" />
    </div>
  );
}

/**
 * The inside of a photo slot, the one look for every bottle photo (DESIGN.md §4.2). The slot is 3:4
 * and the caller supplies its size, border and shadow. A cutout stands on a floor: a wall in the
 * category's colour over a darker floor, every base on the same line. Any other photo fills a mat of
 * the category's colour instead, with no floor. Unknown (null) counts as a cutout, as every photo was
 * drawn before the server said.
 */
export function PhotoPlate({
  category,
  path,
  isCutout,
  alt = "",
  mat = "p-1.5",
}: {
  category: string;
  /** The thumbnail path, relative to the uploads volume. */
  path: string;
  isCutout: boolean | null | undefined;
  alt?: string;
  /** Padding around a photo that is not a cutout; small slots want less. */
  mat?: string;
}) {
  const hex = categoryColor(category).hex;
  const standing = isCutout ?? true;
  return (
    <div className={standing ? "absolute inset-0" : `absolute inset-0 ${mat}`} style={{ backgroundColor: hex }}>
      {standing ? (
        <>
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-[24%] border-t border-foreground"
            style={{ backgroundColor: `color-mix(in srgb, ${hex} 78%, ${FLOOR_INK})` }}
          />
          <CutoutPhoto thumbPath={path} />
        </>
      ) : (
        <div className="relative size-full overflow-hidden">
          <Image src={`/api/images/${path}`} alt={alt} fill unoptimized className="object-cover" />
        </div>
      )}
    </div>
  );
}
