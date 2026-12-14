"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { shelfMatches, type ShelfBottle } from "@/lib/field-guide/model";
import { formatNumeric } from "@/lib/utils";

export function GuideFactComparison({
  shelf,
  bottleId,
  proof,
  bond = false,
}: {
  shelf: ShelfBottle[];
  bottleId?: number;
  proof?: string;
  bond?: boolean;
}) {
  const reason = bond
    ? "Recorded as Bottled in Bond"
    : `Same proof · ${formatNumeric(proof ?? "")}°`;
  const matches = shelfMatches(
    shelf,
    bond ? { kind: "bond" } : { kind: "proof", proof: proof ?? "" },
    bottleId,
  );
  return (
    <details className="fg-fact-comparison">
      <summary>
        {bond ? "Bottled in Bond" : `${formatNumeric(proof ?? "")} proof`}
      </summary>
      <GuideConnections bottles={matches} reason={reason} />
      {matches.length === 0 ? (
        <p className="fg-muted">No other matching bottles on your shelf.</p>
      ) : null}
    </details>
  );
}

export function GuideConnections({
  bottles,
  reason,
  producerId,
}: {
  bottles: ShelfBottle[];
  reason: string;
  producerId?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  if (bottles.length === 0) return null;
  return (
    <section
      className="fg-connections"
      aria-label={`Compare bottles: ${reason}`}
    >
      <div className="fg-compare-heading">
        <span>Compare bottles</span>
        {bottles.length > 2 ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Show fewer" : `View all ${bottles.length}`}
          </button>
        ) : null}
      </div>
      <ul>
        {(expanded ? bottles : bottles.slice(0, 2)).map((b) => (
          <li key={b.id}>
            <Link href={`/bottles/${b.id}`} className="fg-connection">
              <span className="fg-connection-name">
                <strong>{b.brand}</strong> · {b.name}
                {b.barrelNumber ? (
                  <>
                    {" "}
                    · <span className="fg-phrase">Barrel {b.barrelNumber}</span>
                  </>
                ) : null}
              </span>
              <span className="fg-connection-reason">
                {reason}
                {producerId !== undefined &&
                b.inferredDistilleryIds?.includes(producerId)
                  ? " · producer inferred on this bottle"
                  : ""}
              </span>
              <span className="fg-connection-stats">
                <span>
                  {b.proof === null
                    ? "Proof unknown"
                    : `${formatNumeric(b.proof)}°`}
                </span>
                <span>
                  {b.average === null
                    ? "Unrated"
                    : `${Number(b.average).toFixed(1)} / 10`}
                </span>
                <span className="fg-open">
                  Open bottle <ArrowUpRight size={12} aria-hidden />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
