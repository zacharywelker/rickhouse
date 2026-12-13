"use client";

import { useState } from "react";
import Link from "next/link";
import { summarizeOpinion, type OpinionNote } from "@/lib/field-guide/model";
import { formatDate } from "@/lib/utils";
import { ratingColor } from "@/lib/journal/rating";

/** The summary, flavors and time axis always use exactly the same population. */
export function GuideOpinion({
  notes,
  scope,
}: {
  notes: OpinionNote[];
  scope: "bottle" | "vintage" | "label";
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const summary = summarizeOpinion(notes);
  const rated = notes
    .filter((n) => n.rating !== null)
    .sort((a, b) => a.tastedOn.localeCompare(b.tastedOn) || a.id - b.id);
  const recurring = summary.flavors.filter((f) => f.count > 1);
  const flavors = recurring.length ? recurring : summary.flavors;
  const chosen = notes.find((n) => n.id === selected);
  const first = rated[0] ? Date.parse(rated[0].tastedOn) : 0;
  const last = rated.at(-1) ? Date.parse(rated.at(-1)!.tastedOn) : first;
  const x = (n: OpinionNote) =>
    first === last
      ? 50
      : 7 + (86 * (Date.parse(n.tastedOn) - first)) / (last - first);
  const y = (n: OpinionNote) => 65 - Number(n.rating) * 5.5;
  return (
    <section className="fg-opinion" aria-labelledby="guide-opinion-heading">
      <h2 id="guide-opinion-heading">Your overall opinion</h2>
      <p className="fg-scope">
        {scope === "bottle"
          ? "This bottle"
          : scope === "vintage"
            ? "This label · same vintage"
            : "All tastings of this label"}
      </p>
      {notes.length === 0 ? (
        <p className="fg-muted">No tastings recorded yet.</p>
      ) : (
        <>
          <div className="fg-opinion-summary">
            <div>
              <p className="fg-score">
                {summary.average === null ? "—" : summary.average.toFixed(1)}
                <small> / 10</small>
              </p>
              <p className="fg-muted">Average · {summary.rated} rated</p>
              <p className="fg-muted">
                {notes.length} {notes.length === 1 ? "tasting" : "tastings"}
              </p>
            </div>
            <div>
              <p className="fg-muted">
                {recurring.length ? "Recurring" : "Recorded"} flavors
              </p>
              <div className="fg-flavors">
                {flavors.slice(0, 8).map((f) => (
                  <span key={f.word}>
                    {f.word}
                    {f.count > 1 ? ` ×${f.count}` : ""}
                  </span>
                ))}
              </div>
              {flavors.length > 8 ? (
                <details>
                  <summary>{flavors.length - 8} more flavors</summary>
                  <div className="fg-flavors">
                    {flavors.slice(8).map((f) => (
                      <span key={f.word}>
                        {f.word} ×{f.count}
                      </span>
                    ))}
                  </div>
                </details>
              ) : null}
            </div>
          </div>
          {rated.length > 0 ? (
            <div className="fg-trend">
              <p className="fg-muted">Ratings over time</p>
              <div className="fg-chart">
                {[0, 5, 10].map((value) => (
                  <span
                    key={value}
                    className="fg-chart-tick"
                    style={{ top: `${65 - value * 5.5}px` }}
                    aria-hidden
                  >
                    {value}
                  </span>
                ))}
                <svg
                  viewBox="0 0 100 80"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={`Ratings from ${formatDate(rated[0]!.tastedOn)} to ${formatDate(rated.at(-1)!.tastedOn)}, zero to ten`}
                >
                  {[0, 5, 10].map((v) => (
                    <line
                      key={v}
                      x1="0"
                      x2="100"
                      y1={65 - v * 5.5}
                      y2={65 - v * 5.5}
                      stroke="currentColor"
                      strokeOpacity=".18"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                  {rated.length > 1 ? (
                    <polyline
                      points={rated.map((n) => `${x(n)},${y(n)}`).join(" ")}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                </svg>
                {rated.map((n) => (
                  <button
                    type="button"
                    key={n.id}
                    className="fg-pour-dot"
                    style={{
                      left: `${x(n)}%`,
                      top: `${y(n)}px`,
                      background: ratingColor(Number(n.rating)),
                    }}
                    aria-label={`${formatDate(n.tastedOn)}: ${n.rating} out of 10; show tasting`}
                    aria-pressed={selected === n.id}
                    onClick={() => setSelected(n.id)}
                  />
                ))}
              </div>
              <div className="fg-chart-dates">
                <span>{formatDate(rated[0]!.tastedOn)}</span>
                <span>
                  {rated.at(-1)!.tastedOn !== rated[0]!.tastedOn
                    ? formatDate(rated.at(-1)!.tastedOn)
                    : ""}
                </span>
              </div>
            </div>
          ) : null}
          {chosen ? (
            <div className="fg-selected-note" aria-live="polite">
              <strong>{formatDate(chosen.tastedOn)}</strong>
              <p>{chosen.overall || "No written impression."}</p>
              <Link href={`/journal?sel=${chosen.id}`}>
                Open tasting in journal ↗
              </Link>
            </div>
          ) : null}
          <details className="fg-opinion-history">
            <summary>{notes.length} individual tastings</summary>
            <ul>
              {notes.map((n) => (
                <li key={n.id}>
                  <Link href={`/journal?sel=${n.id}`}>
                    {formatDate(n.tastedOn)} ·{" "}
                    {n.rating === null
                      ? "Unrated"
                      : `${formatNumericRating(n.rating)} / 10`}{" "}
                    ↗
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
function formatNumericRating(rating: string) {
  return Number(rating).toFixed(1);
}
