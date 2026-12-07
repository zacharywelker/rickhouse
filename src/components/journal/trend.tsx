"use client";

import { shortDate } from "@/lib/journal/dates";
import { ratingColor } from "@/lib/journal/rating";

/** One rated pour as the trend sees it. */
export type TrendPour = { id: number; date: string; rating: number; variant: string };

const W = 430, H = 64, PL = 8, PR = 8, PT = 8, PB = 16;
const time = (iso: string) => Date.parse(iso);

/**
 * The ratings-by-version line (the mock's `spark2`, journal-interactive-final.html lines 680-687): a dashed average, the line, one
 * clickable dot per rated pour colored by its rating, and a ring that travels to the selected one. `pours` are rated only, oldest
 * first; pours outside `variant` are dimmed. With fewer than two there is no line to draw.
 */
export function Trend({ pours, selectedId, variant, onSelect }: { pours: TrendPour[]; selectedId: number; variant: string | null; onSelect: (id: number) => void }) {
  if (pours.length < 2) return null;
  const t0 = time(pours[0]!.date);
  const t1 = time(pours[pours.length - 1]!.date);
  const x = (p: TrendPour) => PL + ((time(p.date) - t0) / Math.max(1, t1 - t0)) * (W - PL - PR);
  const y = (rating: number) => PT + (1 - rating / 10) * (H - PT - PB);
  const average = pours.reduce((sum, p) => sum + p.rating, 0) / pours.length;
  const selected = pours.find((p) => p.id === selectedId);
  const spot = (p: TrendPour) => `${x(p).toFixed(1)},${y(p.rating).toFixed(1)}`;

  return (
    <div className="my-1 mb-2 overflow-x-auto">
      <svg data-testid="trend" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-label="Ratings over time, oldest at the left. Each dot opens that tasting." className="block h-auto w-full max-w-[460px] overflow-visible text-foreground">
        <line x1={PL} x2={W - PR} y1={y(average)} y2={y(average)} stroke="currentColor" strokeDasharray="3 3" opacity={0.4} />
        <polyline points={pours.map(spot).join(" ")} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={1.2} />
        {pours.map((p) => {
          const label = `${shortDate(p.date)}, ${p.rating.toFixed(1)}, ${p.variant}`;
          return (
            <g
              key={p.id} data-testid="trend-dot" data-pour={p.id} role="button" tabIndex={0} aria-label={label} aria-current={p.id === selectedId ? "true" : undefined}
              opacity={variant === null || p.variant === variant ? 1 : 0.25} className="group cursor-pointer outline-none"
              onClick={() => onSelect(p.id)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(p.id); } }}
            >
              <title>{label}</title>
              <circle data-testid="trend-focus" cx={x(p)} cy={y(p.rating)} r={9} fill="none" strokeWidth={2.5} className="stroke-[var(--ring)] opacity-0 group-focus-visible:opacity-100" />
              <circle cx={x(p)} cy={y(p.rating)} r={11} fill="transparent" />
              <circle cx={x(p)} cy={y(p.rating)} r={4.6} fill={ratingColor(p.rating)} stroke="currentColor" strokeWidth={1} className="transition-[r] group-hover:[r:6.5px] group-focus-visible:[r:6.5px]" />
            </g>
          );
        })}
        {selected ? (
          <circle
            data-testid="trend-ring" cx={x(selected)} cy={y(selected.rating)} r={8} fill="none" stroke="currentColor" strokeWidth={2.4} pointerEvents="none"
            style={{ transition: "cx .42s cubic-bezier(.3,1.25,.4,1), cy .42s cubic-bezier(.3,1.25,.4,1)" }} className="motion-reduce:!transition-none"
          />
        ) : null}
        <text x={PL} y={H - 3} fontSize={9.5} className="fill-muted-foreground">{shortDate(pours[0]!.date)}</text>
        <text x={W - PR} y={H - 3} fontSize={9.5} textAnchor="end" className="fill-muted-foreground">{shortDate(pours[pours.length - 1]!.date)}</text>
      </svg>
    </div>
  );
}

/** "Your first pour" (the mock's `firstPourHTML`, lines 736-739): the one dot on a dashed line with faint dots ahead. */
export function FirstPour({ label, date, rating, compare }: { label: string; date: string; rating: number | null; compare: { spirit: string; onCompare: () => void } | null }) {
  const Y = 34;
  return (
    <section data-testid="first-pour" className="mt-2.5 border-t border-foreground/18 pt-2.5">
      <div className="mb-1 text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase">Your first pour</div>
      <svg viewBox="0 0 430 64" role="img" aria-label="Your first pour is on the left. Future pours will appear to the right." className="h-auto w-full max-w-[430px] overflow-visible text-foreground">
        <line x1={40} x2={352} y1={Y} y2={Y} stroke="currentColor" strokeDasharray="4 5" opacity={0.35} />
        <circle cx={40} cy={Y} r={8} fill={rating === null ? "currentColor" : ratingColor(rating)} stroke="currentColor" strokeWidth={2} />
        {[1, 2, 3].map((i) => (
          <circle key={i} cx={40 + i * 104} cy={Y} r={7} fill="none" stroke="currentColor" strokeWidth={1.4} strokeDasharray="3 3" opacity={0.7 - i * 0.14} />
        ))}
        <text x={40} y={Y + 26} fontSize={10} textAnchor="middle" className="fill-muted-foreground">{shortDate(date)}</text>
        <text x={144} y={Y + 26} fontSize={10} textAnchor="middle" className="fill-muted-foreground">next pour</text>
      </svg>
      <p className="font-display text-[15px] leading-snug"><b className="font-semibold">{label}</b> is just getting started. Pour it again and your ratings will start drawing a line here.</p>
      {/* Compare itself is Task 11: the link appears once the page passes `compare`. */}
      {compare ? (
        <button type="button" onClick={compare.onCompare} className="mt-2.5 inline-flex h-[26px] items-center rounded-[8px] border border-foreground/35 px-2.5 text-xs font-semibold">
          Compare with another {compare.spirit.toLowerCase()}
        </button>
      ) : null}
    </section>
  );
}
