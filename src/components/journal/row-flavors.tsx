"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { flavorWord } from "@/lib/journal/flavors";
import { journalHref, type JournalUrl } from "@/lib/journal/url";

const capsule = "inline-flex h-5 items-center rounded-full border border-foreground/45 px-2 text-[11.5px]";

/** A history row's flavor words as capsules (first six, then +N); a click filters to that flavor without selecting the row. Mock: `flavorChips` and `.fcs` (lines 75, 238, 640). */
export function RowFlavors({ tags, url, rowId }: { tags: string[]; url: JournalUrl; rowId: number }) {
  const router = useRouter();
  if (tags.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-[5px]">
      {tags.slice(0, 6).map((key) => (
        <button
          key={key}
          type="button"
          title={`Show only tastings with ${flavorWord(key)}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            router.push(journalHref({ ...url, flavor: key.split("/").pop(), page: 1, sel: rowId }) as Route);
          }}
          className={`${capsule} cursor-pointer text-foreground hover:bg-foreground/10`}
        >
          {flavorWord(key)}
        </button>
      ))}
      {tags.length > 6 ? <span className={capsule}>+{tags.length - 6}</span> : null}
    </div>
  );
}
