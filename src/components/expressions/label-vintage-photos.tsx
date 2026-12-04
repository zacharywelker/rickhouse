import type { Route } from "next";
import Image from "next/image";
import Link from "next/link";

export type VintagePhotoLink = { id: number; name: string; filePath: string; thumbPath: string | null };

/**
 * The photos of a label's vintages, each with the vintage's name, linking to the vintage's page. Read-only: a vintage's photo is set on
 * its own page. It shows nothing when no vintage has a photo.
 */
export function LabelVintagePhotos({ expressionId, vintages }: { expressionId: number; vintages: VintagePhotoLink[] }) {
  if (vintages.length === 0) return null;
  return (
    <section aria-label="Vintage photos" className="flex flex-col gap-2">
      <h3 className="text-sm text-muted-foreground">Vintages</h3>
      <ul className="flex flex-wrap gap-3">
        {vintages.map((vintage) => (
          <li key={vintage.id} className="w-[96px]">
            <Link
              href={`/expressions/${expressionId}/vintages/${vintage.id}` as Route}
              className="flex flex-col gap-1 text-xs hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="relative block size-[96px] border border-foreground/20 bg-muted/30">
                <Image src={`/api/images/${vintage.thumbPath ?? vintage.filePath}`} alt="" fill unoptimized className="object-contain p-1" />
              </span>
              <span className="line-clamp-2 break-words leading-tight" title={`Vintage ${vintage.name}`}>
                Vintage {vintage.name}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
