import type { Wheel } from "@/lib/tasting-wheels";

/** The eight hues slices cycle through (the iOS app's `FlavorWheelScreen.hues`); the colour only tells neighbours apart. */
export const HUES = ["#F7EA48", "#FC9350", "#F4633A", "#9678D3", "#48D597", "#56B7E6", "#EF426F", "#A6DD45"] as const;
/** Slice text and outlines are ink on the fixed hues in both themes (iOS prints Theme.ink there; #14213D itself is 4.32:1 on #EF426F, so this is the nearest darker ink that reaches 4.5:1 on all eight); a theme token would turn pale in dark mode. */
export const INK = "#121D36";
const INNER_RATIO = 0.42;
const GAP_DEG = 0.6;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** One slice of the ring: starts at the top, runs clockwise, a hair of gap each side (the mock's `slice`, journal-interactive-final.html line 887). */
function slicePath(index: number, count: number, half: number, inner: number): string {
  const step = 360 / count;
  const point = (r: number, degrees: number) => `${half + r * Math.cos(rad(degrees))} ${half + r * Math.sin(rad(degrees))}`;
  const from = -90 + step * index + GAP_DEG;
  const to = -90 + step * (index + 1) - GAP_DEG;
  return `M${point(half, from)}A${half} ${half} 0 0 1 ${point(half, to)}L${point(inner, to)}A${inner} ${inner} 0 0 0 ${point(inner, from)}Z`;
}

/** The small ring that marks the wheel's buttons: all slices in the iOS hues (the mock's `ringIcon`, line 480). */
export function RingIcon({ size, count = 16 }: { size: number; count?: number }) {
  const half = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="flex-none">
      {Array.from({ length: count }, (_, i) => (
        <path key={i} d={slicePath(i, count, half - 0.5, half * INNER_RATIO)} fill={HUES[i % 8]} strokeWidth={size > 20 ? 0.7 : 0.5} stroke={INK} transform={`translate(0.5 0.5)`} />
      ))}
    </svg>
  );
}

/**
 * The wheel as a picture of its categories (the mock's `wheelSvg`, lines 885-896, itself a port of `FlavorWheelScreen.ring`):
 * 300px, the others at 97% scale with a 1px outline, the chosen slice last at full size with a 3px outline, each name along its
 * slice's middle and turned so it never reads upside down. Clicking a slice chooses a category, never a flavor.
 */
export function WheelRing({ wheel, selected, onSelect }: { wheel: Wheel; selected: number; onSelect: (index: number) => void }) {
  const size = 300, half = 150, inner = half * INNER_RATIO;
  const count = wheel.categories.length;
  const step = 360 / count;
  const slice = (index: number, scaled: boolean) => (
    <path
      key={index} data-testid="wheel-slice" data-i={index} d={slicePath(index, count, half, inner)} fill={HUES[index % 8]}
      strokeWidth={scaled ? 1 : 3} stroke={INK} className="cursor-pointer" onClick={() => onSelect(index)}
      transform={scaled ? `translate(${half} ${half}) scale(.97) translate(${-half} ${-half})` : undefined}
    />
  );
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: "visible" }} aria-hidden="true">
      {wheel.categories.map((_, i) => (i === selected ? null : slice(i, true)))}
      {slice(selected, false)}
      {wheel.categories.map((category, i) => {
        const degrees = -90 + step * (i + 0.5);
        const mid = (half * (1 + INNER_RATIO)) / 2;
        const flip = Math.cos(rad(degrees)) < 0;
        const words = category.name.split(" ");
        const lines = words.length > 1 ? [words[0]!, words.slice(1).join(" ")] : [category.name];
        return (
          <g
            key={category.name} transform={`translate(${half + mid * Math.cos(rad(degrees))} ${half + mid * Math.sin(rad(degrees))}) rotate(${flip ? degrees + 180 : degrees})`}
            fontSize={10} fontWeight={600} textAnchor="middle" pointerEvents="none" fill={INK} className="font-sans"
          >
            {lines.map((line, k) => <text key={k} y={(k - (lines.length - 1) / 2) * 12} dominantBaseline="central">{line}</text>)}
          </g>
        );
      })}
    </svg>
  );
}
