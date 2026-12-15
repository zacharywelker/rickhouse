"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Route } from "next";
import type {
  expressionLinks,
  LinkedEntity,
  LinkedMashbill,
} from "@/lib/expressions/queries";
import { ingredientHref } from "@/lib/expressions/ingredient-rules";
import { ingredientColor, orderGrains, sumGrains } from "@/lib/mashbills";
import {
  mashbillHoverKey,
  placeKey,
  shelfMatches,
  type ShelfBottle,
  type AgeComparison,
} from "@/lib/field-guide/model";
import { GuideConnections } from "./connections";
import type { FieldGroup } from "@/db/schema";

type Links = Awaited<ReturnType<typeof expressionLinks>>;
type Props = { links: Links; shelf: ShelfBottle[]; bottleId?: number };
const Selection = createContext<{
  selected: string | null;
  select: (key: string) => void;
}>({ selected: null, select: () => {} });
export function GuideSelectionProvider({ children }: { children: ReactNode }) {
  const [selected, select] = useState<string | null>(null);
  return (
    <Selection.Provider value={{ selected, select }}>
      {children}
    </Selection.Provider>
  );
}

function location(d: LinkedEntity) {
  return (
    [d.city, d.state, d.country].filter(Boolean).join(", ") ||
    "Location not recorded"
  );
}
function sourceReason(d: LinkedEntity) {
  return d.undisclosed
    ? "Same recorded place · producer undisclosed"
    : d.inferred
      ? "Same inferred producer reference"
      : "Same recorded distillery";
}
function sourceMatches(props: Props, d: LinkedEntity) {
  return shelfMatches(
    props.shelf,
    d.undisclosed
      ? { kind: "place", place: placeKey(d) }
      : { kind: "distillery", id: d.id },
    props.bottleId,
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
        {location(d)}
        {d.inferred
          ? " · inferred producer"
          : d.undisclosed
            ? " · undisclosed"
            : ""}
      </p>
    </div>
  );
}
export function GuideOrigins({ links, shelf, bottleId }: Props) {
  if (links.distilleries.length === 0)
    return <p className="fg-muted">Distillery not recorded</p>;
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
  const d = links.distilleries[0]!;
  // A bottle already beside its recipe needn't be repeated beside the origin.
  const recipes = new Set(links.mashbills.map((m) => m.id));
  const matches = sourceMatches({ links, shelf, bottleId }, d).filter(
    (b) => !b.mashbillIds.some((id) => recipes.has(id)),
  );
  return (
    <div className="fg-origins fg-with-connections">
      <div>
        <span className="fg-caption">Distilled by</span>
        <Source d={d} />
      </div>
      <GuideConnections
        bottles={matches}
        reason={sourceReason(d)}
        producerId={d.undisclosed ? undefined : d.id}
      />
    </div>
  );
}

export function GrainRecipe({ mashbill }: { mashbill: LinkedMashbill }) {
  const grains = orderGrains(mashbill.grains ?? []);
  const total = sumGrains(grains);
  return (
    <div className={mashbill.isSecret ? "fg-recipe fg-inferred" : "fg-recipe"}>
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
          Secret recipe
          {grains.length
            ? " · proportions inferred"
            : " · proportions undisclosed"}
        </p>
      ) : null}
      {grains.length > 0 ? (
        <>
          <div className="fg-grain-bar" role="img" aria-label={mashbill.recipe}>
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
              <span
                className="fg-unknown-grain"
                style={{ width: `${100 - total}%` }}
              />
            ) : null}
          </div>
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
          >
            Mashbill not recorded
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function FinishLines({
  links,
  mashbillId,
  global = false,
}: {
  links: Links;
  mashbillId?: number;
  global?: boolean;
}) {
  const finishes = links.finishes.filter((f) =>
    global
      ? f.mashbills.length === 0
      : f.mashbills.some((m) => m.mashbillId === mashbillId),
  );
  const unfinished = global
    ? []
    : links.unfinished.filter((m) => m.mashbillId === mashbillId);
  if (!finishes.length && !unfinished.length) return null;
  return (
    <div className="fg-finish-lines">
      <span className="fg-caption">Finish</span>
      <ol>
        {finishes.map((f) => {
          const share = global
            ? f.share
            : f.mashbills.find((m) => m.mashbillId === mashbillId)?.share;
          return (
            <li key={f.id}>
              {f.slug ? (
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
function mashbillMatches(props: Props, m: LinkedMashbill) {
  return shelfMatches(
    props.shelf,
    { kind: "mashbill", id: m.id },
    props.bottleId,
  );
}
function mashbillReason(m: LinkedMashbill) {
  return m.isSecret
    ? "Same secret mashbill reference"
    : m.isPartial
      ? "Same partial mashbill record"
      : m.isGeneric
        ? "Same recorded mashbill style"
        : "Same recorded mashbill";
}

export function GuideComposition(
  props: Props & {
    age: ReactNode;
    ageComparison?: AgeComparison | null;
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
  const { selected, select } = useContext(Selection);
  const [hovered, setHovered] = useState<string | null>(null);
  const pinned = rows.find((r) => r.key === selected) ?? rows[0];
  return (
    <section
      className="fg-composition"
      aria-labelledby="guide-composition-heading"
    >
      <h2 id="guide-composition-heading" className="fg-section-heading">
        Composition
      </h2>
      {multiple && showAge ? (
        <div className="fg-age">
          <span className="fg-caption">Age</span>
          <div>{age || "Not recorded"}</div>
          {props.ageComparison ? (
            <GuideConnections
              bottles={shelfMatches(
                props.shelf,
                { kind: "age", key: props.ageComparison.key },
                props.bottleId,
              )}
              reason={props.ageComparison.reason}
            />
          ) : null}
        </div>
      ) : null}
      {links.mashbills.length ||
      (links.distilleries.length &&
        (multiple || props.fieldGroup === "whiskey")) ? (
        <div
          className={large ? "fg-components fg-large-blend" : "fg-components"}
        >
          {rows.map((r) => (
            <section
              key={r.key}
              className={`fg-component ${large && pinned?.key === r.key ? "fg-pinned" : ""} ${hovered !== null && r.mashbill && mashbillHoverKey(r.mashbill) === hovered ? "fg-matching" : ""}`}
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
              <div
                className={
                  !large && (r.mashbill || (multiple && r.distillery))
                    ? "fg-with-connections"
                    : ""
                }
              >
                <div>
                  {multiple && r.distillery ? (
                    <div className="fg-component-heading">
                      {large ? (
                        <button
                          type="button"
                          aria-pressed={pinned?.key === r.key}
                          onClick={() => select(r.key)}
                        >
                          {r.distillery.name}
                        </button>
                      ) : (
                        <Source d={r.distillery} />
                      )}
                      {large ? (
                        <p className="fg-muted">{location(r.distillery)}</p>
                      ) : null}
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
                      {large ? (
                        <button
                          type="button"
                          className="fg-select-component"
                          aria-pressed={pinned?.key === r.key}
                          onClick={() => select(r.key)}
                        >
                          Compare this component
                        </button>
                      ) : null}
                      <FinishLines links={links} mashbillId={r.mashbill.id} />
                    </>
                  ) : props.fieldGroup === "whiskey" ? (
                    <p className="fg-muted">Mashbill not recorded</p>
                  ) : null}
                  {multiple && showAge ? (
                    <p className="fg-muted fg-component-age">
                      Component age not recorded
                    </p>
                  ) : null}
                </div>
                {!large && r.mashbill ? (
                  <GuideConnections
                    bottles={mashbillMatches(props, r.mashbill)}
                    reason={mashbillReason(r.mashbill)}
                  />
                ) : !large && multiple && r.distillery ? (
                  <GuideConnections
                    bottles={sourceMatches(props, r.distillery)}
                    reason={sourceReason(r.distillery)}
                    producerId={
                      r.distillery.undisclosed ? undefined : r.distillery.id
                    }
                  />
                ) : null}
              </div>
            </section>
          ))}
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
            .map((i) => (
              <div className="fg-with-connections fg-ingredient" key={i.id}>
                <span>
                  <Link href={ingredientHref(i)} className="fg-fact-link">
                    {i.name}
                  </Link>
                  {i.share !== null ? ` · ${i.share}%` : ""}
                </span>
                <GuideConnections
                  bottles={shelfMatches(
                    props.shelf,
                    { kind: "ingredient", id: i.id },
                    props.bottleId,
                  )}
                  reason={`Same ingredient · ${i.name}`}
                />
              </div>
            ))}
        </div>
      ))}
      {!multiple && showAge ? (
        <div className="fg-age">
          <span className="fg-caption">Age</span>
          <div>{age || "Not recorded"}</div>
          {props.ageComparison ? (
            <GuideConnections
              bottles={shelfMatches(
                props.shelf,
                { kind: "age", key: props.ageComparison.key },
                props.bottleId,
              )}
              reason={props.ageComparison.reason}
            />
          ) : null}
        </div>
      ) : null}
      {showFinishes ? <FinishLines links={links} global /> : null}
      {showFinishes &&
      links.finishes.length === 0 &&
      links.unfinished.length === 0 ? (
        <p className="fg-muted fg-finish-unknown">No finish recorded</p>
      ) : null}
    </section>
  );
}

/** Separate from hover: an explicitly selected component stays until the collector selects another. */
export function GuidePinnedConnections(props: Props) {
  const rows = components(props.links);
  const { selected } = useContext(Selection);
  if (rows.length <= 3) return null;
  const row = rows.find((r) => r.key === selected) ?? rows[0];
  if (!row) return null;
  const matches = row.mashbill
    ? mashbillMatches(props, row.mashbill)
    : row.distillery
      ? sourceMatches(props, row.distillery)
      : [];
  return (
    <section className="fg-pinned-connections" aria-live="polite">
      <span className="fg-caption">Selected component</span>
      {row.distillery ? (
        <Source d={row.distillery} />
      ) : (
        <p>Distillery not linked</p>
      )}
      {row.mashbill ? <GrainRecipe mashbill={row.mashbill} /> : null}
      <GuideConnections
        key={row.key}
        bottles={matches}
        reason={
          row.mashbill
            ? mashbillReason(row.mashbill)
            : row.distillery
              ? sourceReason(row.distillery)
              : "Same recorded source"
        }
        producerId={
          !row.mashbill && row.distillery && !row.distillery.undisclosed
            ? row.distillery.id
            : undefined
        }
      />
      {matches.length === 0 ? (
        <p className="fg-muted">No matching bottles on your shelf.</p>
      ) : null}
    </section>
  );
}
