export type SiblingBottle = {
  id: number;
  state: "sealed" | "open" | "finished";
  fillPct: number;
  pickName: string | null;
  pickedBy: string | null;
  barrelNumber: string | null;
  batch: string | null;
  dateAcquired: string | null;
  storeName: string | null;
  pricePaid: number | null;
  location: string | null;
  dateOpened: string | null;
};

export type BottleLabel = { id: number; base: string; main: string; status: string; groupKey: string | null };
export type SwitcherItem = { ids: number[]; label: BottleLabel; count: number };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDate(iso: string | null, today: string): string | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  if (Number(m[2]) < 1 || Number(m[2]) > 12) return iso;
  const md = `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`;
  return m[1] === today.slice(0, 4) ? md : `${md}, ${m[1]}`;
}

function statusText(s: SiblingBottle): string {
  if (s.state === "sealed") return "Sealed";
  if (s.state === "finished") return "Finished";
  return s.fillPct >= 100 ? "Open · Full" : `Open · ${s.fillPct}%`;
}

/** `money` formats a price paid for the label; the default is a plain dollar sign, the page passes its own currency. */
export function bottleLabels(siblings: SiblingBottle[], today: string, money: (amount: number) => string = (n) => `$${n}`): BottleLabel[] {
  const lead = siblings.map((s) => {
    if (s.pickName) return s.pickName;
    if (s.pickedBy) return s.pickedBy;
    if (s.barrelNumber) return `Barrel ${s.barrelNumber}`;
    return s.batch ? `Batch ${s.batch}` : shortDate(s.dateAcquired, today);
  });
  const status = siblings.map(statusText);
  // Extras in spec order; each is kept only if it raises the number of distinct main + status pairs.
  const extras: ((s: SiblingBottle) => string | null)[] = [
    (s) => (!s.pickName && s.pickedBy && s.barrelNumber ? `Barrel ${s.barrelNumber}` : null),
    (s) => (s.batch && (s.pickName || s.pickedBy || s.barrelNumber) ? `Batch ${s.batch}` : null),
    (s) => (s.pickName || s.pickedBy || s.barrelNumber || s.batch ? shortDate(s.dateAcquired, today) : null),
    (s) => s.storeName,
    (s) => (s.pricePaid != null ? money(s.pricePaid) : null),
    (s) => s.location,
    (s) => { const d = shortDate(s.dateOpened, today); return d ? `opened ${d}` : null; },
  ];
  const join = (parts: (string | null)[][]) => parts.map((p) => p.filter(Boolean).join(" · ") || "Bottle");
  const distinct = (mains: string[]) => new Set(mains.map((m, i) => `${m}|${status[i]}`)).size;

  let parts = lead.map((l) => [l]);
  let mains = join(parts);
  for (const extra of extras) {
    const next = parts.map((p, i) => [...p, extra(siblings[i]!)]);
    const nextMains = join(next);
    if (distinct(nextMains) > distinct(mains)) {
      parts = next;
      mains = nextMains;
    }
  }

  const keyOf = (i: number) => `${mains[i]}|${status[i]}`;
  const total = new Map<string, number>();
  mains.forEach((_, i) => total.set(keyOf(i), (total.get(keyOf(i)) ?? 0) + 1));
  const seen = new Map<string, number>();
  return siblings.map((s, i) => {
    const key = keyOf(i);
    const n = total.get(key)!;
    const main = mains[i]!;
    const st = status[i]!;
    if (n < 2) return { id: s.id, base: main, main, status: st, groupKey: null };
    const k = (seen.get(key) ?? 0) + 1;
    seen.set(key, k);
    return { id: s.id, base: main, main: `${main} (${k} of ${n})`, status: st, groupKey: s.state === "sealed" ? key : null };
  });
}

export function switcherItems(
  labels: BottleLabel[],
  selectedId: number,
  maxVisible = 3,
): { visible: SwitcherItem[]; more: SwitcherItem[] } {
  const items: SwitcherItem[] = [];
  const byGroup = new Map<string, SwitcherItem>();
  for (const l of labels) {
    const g = l.groupKey && byGroup.get(l.groupKey);
    if (g) {
      g.ids.push(l.id);
      g.count++;
    } else {
      const item: SwitcherItem = { ids: [l.id], label: l, count: 1 };
      items.push(item);
      if (l.groupKey) byGroup.set(l.groupKey, item);
    }
  }
  for (const it of items) if (it.count > 1) it.label = { ...it.label, main: it.label.base };
  const visible = items.slice(0, maxVisible);
  const sel = items.find((it) => it.ids.includes(selectedId));
  if (sel && !visible.includes(sel)) visible[visible.length - 1] = sel;
  return { visible, more: items.filter((it) => !visible.includes(it)) };
}
