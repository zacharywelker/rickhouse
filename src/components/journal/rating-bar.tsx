import { ratingColor } from "@/lib/journal/rating";

const SIZES = {
  row: { box: "w-9", num: "text-sm", bar: "h-1 w-9" },
  mini: { box: "w-[44px]", num: "text-[13px]", bar: "h-1 w-[44px]" },
  pane: { box: "w-[100px]", num: "text-[26px] leading-none", bar: "h-[7px] w-[100px]" },
} as const;

/**
 * A rating as a number in ink plus a flat bar. The color lives only on the fill; the number is never tinted.
 * Row and mini sizes render nothing for an unrated pour; the pane says "Not rated".
 * Copied from the mock's `.bar2` / `.rbig` rules (journal-interactive-final.html lines ~77 and ~202); mini is its Other pours bar.
 */
export function RatingBar({ value, size }: { value: number | null; size: "row" | "mini" | "pane" }) {
  if (value === null || Number.isNaN(value)) {
    return size === "pane" ? <span className="text-xs text-muted-foreground">Not rated</span> : null;
  }
  const s = SIZES[size];
  return (
    <div data-testid="rating-bar" className={`${s.box} text-right`}>
      <b className={`${s.num} font-semibold`}>
        {value.toFixed(1)}
        {size === "pane" ? <small className="text-xs font-normal text-muted-foreground">/10</small> : null}
      </b>
      <div className={`relative ml-auto mt-[3px] border border-control-edge ${s.bar}`}>
        <i className="absolute inset-y-0 left-0" style={{ width: `${value * 10}%`, background: ratingColor(value) }} />
      </div>
    </div>
  );
}
