export function headlineText(
  total: number,
  week: { count: number; leader: { category: string; average: number } | null },
): string {
  if (total === 0) return "";
  if (total < 4) {
    return `${total === 1 ? "One pour" : `${total} pours`} so far. Pour the same bottle again to start a trend.`;
  }
  if (week.count === 0) return "Nothing poured this week yet.";

  const words = ["", "One", "Two", "Three", "Four", "Five", "Six"];
  const count = words[week.count] ?? String(week.count);
  const pours = `${count} ${week.count === 1 ? "pour" : "pours"} this week.`;
  return week.leader
    ? `${pours} ${week.leader.category} leads, ${week.leader.average.toFixed(1)} on average.`
    : pours;
}
