import { ratingColor } from "@/lib/journal/rating";

/**
 * A rating as a number in ink plus a flat bar. The color lives only on the fill; the number is never tinted.
 * Row size renders nothing for an unrated pour; the pane says "Not rated".
 * Copied from the mock's `.bar2` / `.rbig` rules (journal-interactive-final.html lines ~200 and ~324).
 */
export function RatingBar({ value, size }: { value: number | null; size: "row" | "pane" }) {
  if (value === null || Number.isNaN(value)) {
    return size === "pane" ? <span className="text-xs text-muted-foreground">Not rated</span> : null;
  }
  const big = size === "pane";
  return (
    <div data-testid="rating-bar" className={big ? "w-[100px] text-right" : "w-9 text-right"}>
      <b className={big ? "text-[26px] leading-none font-semibold" : "text-sm font-semibold"}>
        {value.toFixed(1)}
        {big ? <small className="text-xs font-normal text-muted-foreground">/10</small> : null}
      </b>
      <div className={`relative ml-auto mt-[3px] border border-foreground ${big ? "h-[7px] w-[100px]" : "h-1 w-9"}`}>
        <i className="absolute inset-y-0 left-0" style={{ width: `${value * 10}%`, background: ratingColor(value) }} />
      </div>
    </div>
  );
}
