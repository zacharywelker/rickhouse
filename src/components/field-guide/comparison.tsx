"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ingredientColor, orderGrains } from "@/lib/mashbills";
import type {
  CompareBottle,
  CompareComponent,
  CompareTarget,
  Verdict,
} from "@/lib/field-guide/compare";
import type { ShelfBottle } from "@/lib/field-guide/model";
import {
  ageText,
  likeEntries,
  rowItems,
  toCompare,
  verdictLabel,
  type LikeEntry,
  type RowItem,
  type SelectionPick,
} from "@/lib/field-guide/comparison-rows";
import { formatMoney } from "@/lib/utils";
import { useGuideSelection } from "./selection";

const SHOWN = 4;
const num = (n: number) => String(Math.round(n * 100) / 100);

type Extras = {
  /** The bottle being read, by its name. */
  focusName: string;
  finishNames?: Record<number, string>;
  /** Names for a finish or ingredient pick, keyed `finish:3` or `ingredient:5`. */
  pickNames?: Record<string, string>;
  currency?: string;
};

function matchText(
  focus: CompareBottle,
  target: CompareTarget,
  pick: SelectionPick | null,
  pickNames: Record<string, string> = {},
): string | null {
  if (pick) {
    if (pick.kind === "age") return "matching age";
    if (pick.kind === "finish-group") return "matching finish";
    if (!("id" in pick)) return null;
    const name = pickNames[`${pick.kind}:${pick.id}`];
    return name ? `matching ${name}` : `matching ${pick.kind}`;
  }
  const multi = focus.components.length > 1;
  if (target.kind === "component")
    return multi ? `matching component ${target.index + 1}` : "matching mashbill";
  return multi ? "matching all components" : null;
}

function Mashbill({ components }: { components: CompareComponent[] }) {
  if (components.length === 0) return <>—</>;
  return (
    <>
      {components.map((c, i) =>
        c.grains ? (
          <div className="fg-cmp-mash" key={i}>
            <div className="fg-grain-bar" role="img" aria-label={c.grains.map((g) => `${g.percent}% ${g.grain}`).join(", ")}>
              {orderGrains(c.grains).map((g) => (
                <span
                  key={g.grain}
                  style={{ width: `${Number(g.percent)}%`, background: ingredientColor(g.grain) }}
                />
              ))}
            </div>
            <div className="fg-grain-labels">
              {orderGrains(c.grains).map((g) => (
                <span key={g.grain}>
                  <i aria-hidden style={{ background: ingredientColor(g.grain) }} />
                  {Number(g.percent)}% {g.grain}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="fg-muted" key={i}>
            Undisclosed
          </div>
        ),
      )}
    </>
  );
}

function Details({
  focus,
  other,
  entry,
  focusName,
  otherName,
  finishNames = {},
  currency,
}: {
  focus: CompareBottle;
  other: CompareBottle;
  entry: LikeEntry;
  focusName: string;
  otherName: string;
  finishNames?: Record<number, string>;
  currency?: string;
}) {
  const { result: r } = entry;
  const shared = new Set(r.finish.verdict === "part" ? r.finish.shared : []);
  const finishes = (ids: number[]): ReactNode =>
    ids.length === 0
      ? "—"
      : ids.map((id, i) => (
          <span key={id}>
            {i > 0 ? ", " : null}
            {shared.has(id) ? (
              <span className="fg-matched">{finishNames[id] ?? ""}</span>
            ) : (
              (finishNames[id] ?? "")
            )}
          </span>
        ));
  const proof = (p: number | null) => (p === null ? "—" : `${num(p)} / ${num(p / 2)}%`);
  const near = (d: number | null): Verdict =>
    d === null ? "unknown" : Math.abs(d) < 1 ? "same" : "different";
  const money = (n: number | null) =>
    n === null ? "—" : formatMoney(String(n), currency);
  const rating = (n: number | null) => (n === null ? "Unrated" : n.toFixed(1));
  const rows: { label: string; a: ReactNode; b: ReactNode; v: Verdict | null }[] = [
    {
      label: "Mashbill",
      a: <Mashbill components={focus.components} />,
      b: <Mashbill components={other.components} />,
      v: r.mashbill.verdict,
    },
    {
      label: "Age",
      a: ageText(focus.ageMonths) ?? "—",
      b: ageText(other.ageMonths) ?? "—",
      v: r.age.verdict,
    },
    {
      label: "Finish",
      a: finishes(focus.finishIds),
      b: finishes(other.finishIds),
      v: r.finish.verdict,
    },
    {
      label: "Proof / ABV",
      a: proof(focus.proof),
      b: proof(other.proof),
      v: near(r.proofDelta),
    },
    {
      label: "Price",
      a: money(focus.pricePaid),
      b: money(other.pricePaid),
      v: near(r.priceDelta),
    },
    { label: "Rating", a: rating(focus.rating), b: rating(other.rating), v: null },
  ];
  return (
    <div className="fg-cmp-detail">
      <table>
        <caption>Full comparison</caption>
        <thead>
          <tr>
            <th scope="col">Fact</th>
            <th scope="col">{focusName}</th>
            <th scope="col">{otherName}</th>
            <th scope="col">Verdict</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const v = verdictLabel(row.v);
            return (
              <tr key={row.label} className={v?.tone === "diff" ? "fg-differs" : ""}>
                <th scope="row">{row.label}</th>
                <td>{row.a}</td>
                <td>{row.b}</td>
                <td>
                  {v ? (
                    <span>
                      <span aria-hidden>{v.mark}</span> {v.text}
                    </span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const Items = ({ label, items }: { label: string; items: RowItem[] }) => (
  <p className="fg-cmp-group">
    <span className="fg-caption">{label}</span>
    {items.length === 0 ? (
      <span className="fg-muted">{label === "Alike" ? "Nothing in common" : "Nothing different"}</span>
    ) : (
      items.map((i) => (
        <span className="fg-cmp-item" key={i.text}>
          <span aria-hidden>{i.mark}</span>
          {i.sr ? <span className="sr-only">{i.sr} </span> : " "}
          {i.text}
        </span>
      ))
    )}
  </p>
);

export function GuideComparison({
  focus,
  shelf,
  target,
  pick,
  exact,
  onExact,
  focusName,
  finishNames,
  pickNames,
  currency,
}: {
  focus: CompareBottle;
  shelf: ShelfBottle[];
  target: CompareTarget;
  pick: SelectionPick | null;
  exact: boolean;
  onExact?: (exact: boolean) => void;
} & Extras) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [all, setAll] = useState(false);
  const list = useMemo(() => likeEntries(focus, shelf, target, pick, exact), [focus, shelf, target, pick, exact]);
  const named = matchText(focus, target, pick, pickNames);
  const nameOf = (b: ShelfBottle) => {
    const base = `${b.brand} ${b.name}`;
    const withBarrel = b.barrelNumber ? `${base} · Barrel ${b.barrelNumber}` : base;
    return withBarrel === focusName ? `${withBarrel} (#${b.id})` : withBarrel;
  };
  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return (
    <section className="fg-comparison" aria-labelledby="guide-comparison-heading">
      <div className="fg-comparison-head">
        <h2 id="guide-comparison-heading" className="fg-section-heading">
          Comparison
          {named ? <small> · {named}</small> : null}
        </h2>
        <label className="fg-exact">
          <input
            type="checkbox"
            checked={exact}
            onChange={(e) => onExact?.(e.target.checked)}
          />{" "}
          Exact only
        </label>
      </div>
      {list.length === 0 ? (
        <p className="fg-muted">Nothing on your shelf is like this yet.</p>
      ) : (
        <ul className="fg-cmp-list">
          {(all ? list : list.slice(0, SHOWN)).map((entry) => {
            const b = entry.bottle;
            const other = toCompare(b);
            const items = rowItems(focus, other, entry.result, target, currency);
            const isOpen = open.has(b.id);
            return (
              <li key={b.id} className="fg-cmp-row">
                <div className="fg-cmp-main">
                  <Link href={`/bottles/${b.id}`} className="fg-cmp-name">
                    <strong>{b.brand}</strong> · {b.name}
                    {b.barrelNumber ? (
                      <>
                        {" "}
                        · <span className="fg-phrase">Barrel {b.barrelNumber}</span>
                      </>
                    ) : null}
                  </Link>
                  <span className="fg-muted">
                    {other.proof === null
                      ? "Proof unknown"
                      : `${num(other.proof)} proof · ${num(other.proof / 2)}% ABV`}
                    {other.rating !== null ? ` · ${other.rating.toFixed(1)}` : ""}
                  </span>
                </div>
                <div className="fg-cmp-groups">
                  <Items label="Alike" items={items.alike} />
                  <Items label="Differs" items={items.differs} />
                </div>
                <button
                  type="button"
                  className="fg-cmp-toggle"
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Hide" : "Show"} details for ${nameOf(b)}`}
                  onClick={() => toggle(b.id)}
                >
                  {isOpen ? "Hide" : "Details"}
                </button>
                {isOpen ? (
                  <Details
                    focus={focus}
                    other={other}
                    entry={entry}
                    focusName={focusName}
                    otherName={nameOf(b)}
                    finishNames={finishNames}
                    currency={currency}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {list.length > SHOWN ? (
        <button type="button" className="fg-cmp-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      ) : null}
    </section>
  );
}

/** The page's Comparison, following whatever Composition has selected. */
export function GuideComparisonSection(
  props: { focus: CompareBottle; shelf: ShelfBottle[] } & Extras,
) {
  const { target, pick, exact, setExact } = useGuideSelection();
  return (
    <GuideComparison
      {...props}
      target={target}
      pick={pick}
      exact={exact}
      onExact={setExact}
    />
  );
}
