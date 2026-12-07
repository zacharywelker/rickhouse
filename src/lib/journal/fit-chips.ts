/** How many rows `widths` take when laid out left to right in a box `box` wide with `gap` between neighbours, wrapping as flex-wrap does. */
function rowsOf(widths: number[], box: number, gap: number): number {
  let rows = 1;
  let x = 0;
  for (const width of widths) {
    if (x > 0 && x + gap + width > box) { rows += 1; x = width; } else x = x > 0 ? x + gap + width : width;
  }
  return widths.length === 0 ? 0 : rows;
}

/**
 * How many leading chips to show in at most `maxRows` rows. When they do not all fit, the last row also holds a "+N" chip `plus` wide, so
 * the count is the most chips that fit together with it (possibly none).
 */
export function fitChips(widths: number[], plus: number, box: number, gap: number, maxRows: number): number {
  if (rowsOf(widths, box, gap) <= maxRows) return widths.length;
  for (let count = widths.length - 1; count > 0; count -= 1) {
    if (rowsOf([...widths.slice(0, count), plus], box, gap) <= maxRows) return count;
  }
  return 0;
}
