import Image from "next/image";
import type { FieldGroup } from "@/db/schema";
import { categoryColorVar } from "@/lib/bottles/category-color";
import { cn } from "@/lib/utils";

/**
 * The framed bottle photo: the photo when there is one, else the category-colored frame with a bottle shape. The width comes from
 * `className`. CSS from the mock's `.frame` rules (journal-interactive-final.html lines ~23-30).
 */
export function BottleFrame({ group, thumbPath, className, testId, size }: {
  group: FieldGroup;
  thumbPath: string | null;
  className: string;
  testId: string;
  /** The photo's pixel width, for the image request. */
  size: number;
}) {
  return (
    <div
      data-testid={testId}
      aria-hidden="true"
      style={{ "--c": categoryColorVar(group) } as React.CSSProperties}
      className={cn("relative aspect-[3/4] overflow-hidden rounded-[4px] border border-foreground bg-[var(--c)] shadow-[2px_2px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]", className)}
    >
      {thumbPath ? (
        <Image src={`/api/images/${thumbPath}`} alt="" width={size} height={Math.round((size * 4) / 3)} unoptimized className="size-full object-cover" />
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
