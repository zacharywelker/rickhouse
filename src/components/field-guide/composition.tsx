"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Route } from "next";
import type {
  expressionLinks,
  LinkedEntity,
  LinkedMashbill,
} from "@/lib/expressions/queries";
import { ingredientHref } from "@/lib/expressions/ingredient-rules";
import { ingredientColor, orderGrains, sumGrains } from "@/lib/mashbills";
import { assignmentLabel } from "@/lib/mashbill-styles/catalog";
import {
  mashbillHoverKey,
  type ShelfBottle,
} from "@/lib/field-guide/model";
import type { CompareBottle, CompareTarget } from "@/lib/field-guide/compare";
import {
  likeEntries,
  samePick,
  sameTarget,
  type SelectionPick,
} from "@/lib/field-guide/comparison-rows";
import { useGuideSelection } from "./selection";
import { TapNote } from "./tap-note";
import type { FieldGroup } from "@/db/schema";

type Links = Awaited<ReturnType<typeof expressionLinks>>;
type Props = {
  links: Links;
  /** The owner's shelf; only needed with a focus, since a label page compares nothing. */
  shelf?: ShelfBottle[];
  /** The bottle being read. Without it (a label page) nothing here can be compared. */
  focus?: CompareBottle;
};

/** What the chips and finish buttons need: the live selection and how many shelf bottles each choice would list. */
const NO_SHELF: ShelfBottle[] = [];
function useCompare({ focus, shelf = NO_SHELF }: Pick<Props, "focus" | "shelf">) {
  const sel = useGuideSelection();
  // Hovering a component re-renders this page and counting is a whole-shelf comparison, so every chip's count is worked out once per selection.
  const counts = useMemo(() => {
    const out = new Map<string, number>();
    if (!focus) return out;
    const asks: Array<[CompareTarget, SelectionPick | null]> = [
      [{ kind: "all" }, null],
      ...focus.components.map((_, index): [CompareTarget, null] => [{ kind: "component", index }, null]),
      [sel.defaultTarget, { kind: "age" }],
      [sel.defaultTarget, { kind: "finish-group" }],
    ];
    for (const [target, pick] of asks)
      out.set(JSON.stringify([target, pick]), likeEntries(focus, shelf, target, pick, sel.exact).length);
    return out;
  }, [focus, shelf, sel.exact, sel.defaultTarget]);
  return {
    sel,
    enabled: focus !== undefined,
    count: (target: CompareTarget, pick: SelectionPick | null) =>
      counts.get(JSON.stringify([target, pick])) ?? 0,
    picked: (pick: SelectionPick) => samePick(sel.pick, pick),
    onTarget: (target: CompareTarget) =>
      !sel.pick && sameTarget(sel.target, target),
  };
}
type Compare = ReturnType<typeof useCompare>;

function LikeChip({
  n,
  on,
  label,
  onClick,
}: {
  n: number;
  on: boolean;
  label: string;
  onClick: () => void;
}) {
  if (n === 0) return null;
  return (
    <button
      type="button"
      className="fg-like"
      aria-pressed={on}
      aria-label={`${n} like this: ${label}`}
      onClick={onClick}
    >
      <b>{n}</b> like this
    </button>
  );
}

function location(d: LinkedEntity) {
  return (
    [d.city, d.state, d.country].filter(Boolean).join(", ") ||
    "—"
  );
}
function Source({ d }: { d: LinkedEntity }) {
  return (
    <div className="fg-source-name">
      {d.slug ? (
        <Link href={`/distilleries/${d.slug}` as Route}>{d.name}</Link>
      ) : (
        <strong>{d.name}</strong>
      )}
      <p className="fg-muted">
        {d.inferred ? (
          <TapNote note="Producer identified from outside the label">{location(d)}</TapNote>
        ) : (
          location(d)
        )}
        {d.undisclosed && !d.inferred ? " · undisclosed" : ""}
      </p>
    </div>
  );
}
export function GuideOrigins({ links }: Pick<Props, "links">) {
  if (links.distilleries.length === 0)
    return <p className="fg-muted">Undisclosed</p>;
  if (links.distilleries.length > 1) {
    const places = [
      ...new Set(
        links.distilleries
          .map((d) => [d.state, d.country].filter(Boolean).join(", "))
          .filter(Boolean),
      ),
    ];
    return (
      <div className="fg-origins">
        <span className="fg-caption">Distilled by</span>
        <p>
          <strong>{links.distilleries.length} distilleries</strong> ·{" "}
          {places.length <= 3
            ? places.join(" · ")
            : `${places.length} recorded places`}
        </p>
      </div>
    );
  }
  return (
    <div className="fg-origins">
      <span className="fg-caption">Distilled by</span>
      <Source d={links.distilleries[0]!} />
    </div>
  );
}

const MASHBILL_NOTE = "Mashbill identified from outside the label";

export function GrainRecipe({ mashbill }: { mashbill: LinkedMashbill }) {
  const grains = orderGrains(mashbill.grains ?? []);
  const total = sumGrains(grains);
  const { inferred } = mashbill;
  const bar = (
    <div
      className={inferred ? "fg-grain-bar fg-inferred" : "fg-grain-bar"}
      role="img"
      aria-label={mashbill.recipe}
    >
      {grains.map((g) => (
        <span
          key={g.grain}
          style={{
            width: `${Number(g.percent)}%`,
            background: ingredientColor(g.grain),
          }}
        />
      ))}
      {mashbill.isPartial && total < 100 ? (
        <span className="fg-unknown-grain" style={{ width: `${100 - total}%` }} />
      ) : null}
    </div>
  );
  return (
    <div className="fg-recipe">
      {mashbill.isSecret || mashbill.isGeneric ? (
        <p>
          <Link
            href={`/mashbills/${mashbill.id}` as Route}
            className="fg-fact-link"
          >
            {mashbill.name}
          </Link>
        </p>
      ) : null}
      {mashbill.isSecret ? (
        <p className="fg-muted">
          Secret recipe{grains.length ? "" : " · proportions undisclosed"}
        </p>
      ) : null}
      {grains.length > 0 ? (
        <>
          {inferred ? (
            <TapNote note={MASHBILL_NOTE}>{bar}</TapNote>
          ) : (
            bar
          )}
          <Link
            href={`/mashbills/${mashbill.id}` as Route}
            className="fg-grain-labels fg-fact-link"
            aria-label={`Open mashbill: ${mashbill.recipe || mashbill.name}`}
          >
            {grains.map((g) => (
              <span key={g.grain}>
                <i
                  aria-hidden
                  style={{ background: ingredientColor(g.grain) }}
                />
                {Number(g.percent)}% {g.grain}
              </span>
            ))}
            {mashbill.isPartial && total < 100 ? (
              <span>{Number((100 - total).toFixed(2))}% undisclosed</span>
            ) : null}
          </Link>
        </>
      ) : !(mashbill.isSecret || mashbill.isGeneric) ? (
        <p className="fg-muted">
          <Link
            href={`/mashbills/${mashbill.id}` as Route}
            className="fg-fact-link"
            aria-label="Mashbill not recorded"
          >
            —
          </Link>
        </p>
      ) : null}
      {mashbill.assigned && mashbill.assigned.family !== "unknown" ? (
        <p className="fg-muted">{assignmentLabel(mashbill.assigned)}</p>
      ) : null}
      {inferred && grains.length === 0 ? (
        <p className="fg-muted">
          <TapNote note={MASHBILL_NOTE}>Inferred</TapNote>
        </p>
      ) : null}
    </div>
  );
}

function FinishLines({
  links,
  mashbillId,
  global = false,
  compare,
}: {
  links: Links;
  mashbillId?: number;
  global?: boolean;
  compare: Compare;
}) {
  const finishes = links.finishes.filter((f) =>
    global
      ? f.mashbills.length === 0
      : f.mashbills.some((m) => m.mashbillId === mashbillId),
  );
  const unfinished = global
    ? []
    : links.unfinished.filter((m) => m.mashbillId === mashbillId);
  const group: SelectionPick = { kind: "finish-group" };
  const { sel } = compare;
  // The group chip compares the bottle's whole finish set, so it shows wherever the finishes are assigned.
  const chip =
    global && compare.enabled && links.finishes.length > 0 ? (
      <LikeChip
        n={compare.count(sel.defaultTarget, group)}
        on={compare.picked(group)}
        label="Finish"
        onClick={() => sel.pickFact(group)}
      />
    ) : null;
  if (!finishes.length && !unfinished.length)
    return chip ? (
      <div className={`fg-finish-lines ${compare.picked(group) ? "fg-sel" : ""}`}>
        <span className="fg-caption">Finish group</span>
        {chip}
      </div>
    ) : null;
  return (
    <div
      className={`fg-finish-lines ${global && compare.picked(group) ? "fg-sel" : ""}`}
    >
      <span className="fg-caption">Finish</span>
      <ol>
        {finishes.map((f) => {
          const share = global
            ? f.share
            : f.mashbills.find((m) => m.mashbillId === mashbillId)?.share;
          const pick: SelectionPick = { kind: "finish", id: f.id };
          return (
            <li key={f.id} className={compare.picked(pick) ? "fg-sel" : ""}>
              {compare.enabled ? (
                <button
                  type="button"
                  className="fg-fact-link"
                  aria-pressed={compare.picked(pick)}
                  onClick={() => sel.pickFact(pick)}
                >
                  {f.name}
                </button>
              ) : f.slug ? (
                <Link href={`/finishes/${f.slug}` as Route}>{f.name}</Link>
              ) : (
                f.name
              )}
              {f.finishType ? ` · ${f.finishType}` : ""}
              {f.amount !== null ? ` · ${f.amount} months` : ""}
              {share !== null && share !== undefined
                ? ` · ${Number(share)}% of blend`
                : ""}
            </li>
          );
        })}
        {unfinished.map((u) => (
          <li key={u.mashbillId}>
            Unfinished
            {u.share !== null ? ` · ${Number(u.share)}% of blend` : ""}
          </li>
        ))}
      </ol>
      {chip}
    </div>
  );
}

function components(links: Links) {
  const rows = links.mashbills.map((m) => ({
    key: `m${m.id}`,
    mashbill: m as LinkedMashbill | undefined,
    distillery: links.distilleries.find((d) => d.id === m.distilleryId),
  }));
  for (const d of links.distilleries)
    if (!rows.some((r) => r.distillery?.id === d.id))
      rows.push({ key: `d${d.id}`, mashbill: undefined, distillery: d });
  return rows;
}
export function GuideComposition(
  props: Props & {
    age: ReactNode;
    ingredientsLabel: string;
    fieldGroup: FieldGroup;
    showAge?: boolean;
    showFinishes?: boolean;
  },
) {
  const {
    links,
    age,
    ingredientsLabel,
    showAge = true,
    showFinishes = true,
  } = props;
  const rows = components(links);
  const large = rows.length > 3;
  const multiple = links.distilleries.length > 1 || links.mashbills.length > 1;
  const compare = useCompare(props);
  const { sel } = compare;
  const [hovered, setHovered] = useState<string | null>(null);
  let seen = 0;
  const indexed = rows.map((r) => ({ ...r, index: r.mashbill ? seen++ : -1 }));
  const agePick: SelectionPick = { kind: "age" };
  const ageBlock = showAge ? (
    <div className={`fg-age ${compare.picked(agePick) ? "fg-sel" : ""}`}>
      <span className="fg-caption">Age</span>
      <div>{age || "—"}</div>
      {compare.enabled ? (
        <LikeChip
          n={compare.count(sel.defaultTarget, agePick)}
          on={compare.picked(agePick)}
          label="Age"
          onClick={() => sel.pickFact(agePick)}
        />
      ) : null}
    </div>
  ) : null;
  const pickedFinish =
    sel.pick?.kind === "finish"
      ? links.finishes.find((f) => f.id === (sel.pick as { id: number }).id)
      : undefined;
  const pickedIngredient =
    sel.pick?.kind === "ingredient"
      ? links.ingredients.find((i) => i.id === (sel.pick as { id: number }).id)
      : undefined;
  const strip = pickedFinish
    ? {
        name: pickedFinish.name,
        kind: "finish",
        href: pickedFinish.slug ? `/finishes/${pickedFinish.slug}` : null,
      }
    : pickedIngredient
      ? {
          name: pickedIngredient.name,
          kind: pickedIngredient.kind === "maguey" ? "maguey" : "ingredient",
          href: ingredientHref(pickedIngredient) as string,
        }
      : null;
  return (
    <section
      className="fg-composition"
      aria-labelledby="guide-composition-heading"
    >
      <h2 id="guide-composition-heading" className="fg-section-heading">
        Composition
        {multiple && compare.enabled ? (
          <span className="fg-heading-end">
            <button
              type="button"
              className="fg-all-chip"
              aria-pressed={compare.onTarget({ kind: "all" })}
              onClick={() => sel.pickTarget({ kind: "all" })}
            >
              All components · {compare.count({ kind: "all" }, null)}
            </button>
          </span>
        ) : null}
      </h2>
      {multiple ? ageBlock : null}
      {links.mashbills.length ||
      (links.distilleries.length &&
        (multiple || props.fieldGroup === "whiskey")) ? (
        <div
          className={large ? "fg-components fg-large-blend" : "fg-components"}
        >
          {indexed.map((r) => {
            const target: CompareTarget = { kind: "component", index: r.index };
            const selected = r.index >= 0 && compare.onTarget(target);
            return (
              <section
                key={r.key}
                className={`fg-component ${selected ? "fg-sel" : ""} ${hovered !== null && r.mashbill && mashbillHoverKey(r.mashbill) === hovered ? "fg-matching" : ""}`}
                onMouseEnter={() =>
                  setHovered(r.mashbill ? mashbillHoverKey(r.mashbill) : null)
                }
                onMouseLeave={() => setHovered(null)}
                onFocus={() =>
                  setHovered(r.mashbill ? mashbillHoverKey(r.mashbill) : null)
                }
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget))
                    setHovered(null);
                }}
              >
                {r.index >= 0 && compare.enabled ? (
                  <LikeChip
                    n={compare.count(target, null)}
                    on={selected}
                    label={multiple ? `Component ${r.index + 1}` : "Mashbill"}
                    onClick={() => sel.pickTarget(target)}
                  />
                ) : null}
                <div>
                  {multiple && r.distillery ? (
                    <div className="fg-component-heading">
                      <Source d={r.distillery} />
                    </div>
                  ) : multiple ? (
                    <p className="fg-muted">
                      Distillery not linked to this mashbill
                    </p>
                  ) : null}
                  {r.mashbill ? (
                    <>
                      <span className="fg-caption">
                        Mashbill
                        {r.mashbill.amount !== null
                          ? ` · ${Number(r.mashbill.amount)}% of blend`
                          : ""}
                      </span>
                      <GrainRecipe mashbill={r.mashbill} />
                      <FinishLines
                        links={links}
                        mashbillId={r.mashbill.id}
                        compare={compare}
                      />
                    </>
                  ) : props.fieldGroup === "whiskey" ? (
                    <p className="fg-muted"><span aria-hidden="true">—</span><span className="sr-only">Mashbill not recorded</span></p>
                  ) : null}
                  {multiple && showAge ? (
                    <p className="fg-muted fg-component-age">
                      <span aria-hidden="true">—</span><span className="sr-only">Component age not recorded</span>
                    </p>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      ) : null}
      {[...new Set(links.ingredients.map((i) => i.kind))].map((kind) => (
        <div className="fg-ingredients" key={kind}>
          <span className="fg-caption">
            {kind === "flavor"
              ? "Flavors"
              : kind === "botanical"
                ? "Botanicals"
                : kind === "gin_base"
                  ? "Base spirits"
                  : kind === "maguey"
                    ? "Magueys"
                    : kind === "distillate"
                      ? "Distillate"
                      : ingredientsLabel}
          </span>
          {links.ingredients
            .filter((i) => i.kind === kind)
            .map((i) => {
              const pick: SelectionPick = { kind: "ingredient", id: i.id };
              return (
                <div
                  className={`fg-ingredient ${compare.picked(pick) ? "fg-sel" : ""}`}
                  key={i.id}
                >
                  <span>
                    {compare.enabled ? (
                      <button
                        type="button"
                        className="fg-fact-link"
                        aria-pressed={compare.picked(pick)}
                        onClick={() => sel.pickFact(pick)}
                      >
                        {i.name}
                      </button>
                    ) : (
                      <Link href={ingredientHref(i)} className="fg-fact-link">
                        {i.name}
                      </Link>
                    )}
                    {i.share !== null ? ` · ${i.share}%` : ""}
                  </span>
                </div>
              );
            })}
        </div>
      ))}
      {!multiple ? ageBlock : null}
      {showFinishes ? (
        <FinishLines
          links={links}
          global
          compare={compare}
        />
      ) : null}
      {showFinishes &&
      links.finishes.length === 0 &&
      links.unfinished.length === 0 ? (
        <p className="fg-muted fg-finish-unknown">No finish recorded</p>
      ) : null}
      {strip ? (
        <div className="fg-pick-strip" role="group" aria-label={strip.name}>
          <b>{strip.name}</b>
          <span className="fg-muted">{strip.kind}</span>
          {strip.href ? (
            <Link href={strip.href as Route} className="fg-fact-link">
              Open {strip.kind} page
            </Link>
          ) : null}
          <button
            type="button"
            onClick={sel.clear}
            aria-label={`Stop comparing on ${strip.name}`}
          >
            Clear
          </button>
        </div>
      ) : null}
    </section>
  );
}
