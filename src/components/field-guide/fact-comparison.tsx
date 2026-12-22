import Link from "next/link";
import { shelfMatches, type ShelfBottle } from "@/lib/field-guide/model";
import { formatNumeric } from "@/lib/utils";

/** The proof or Bottled in Bond designation, opening to the other bottles on the shelf that share it. */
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
      <p className="fg-muted">{reason}</p>
      {matches.length === 0 ? (
        <p className="fg-muted">No other matching bottles on your shelf.</p>
      ) : (
        <ul className="fg-fact-list">
          {matches.map((b) => (
            <li key={b.id}>
              <Link href={`/bottles/${b.id}`} className="fg-fact-link">
                <strong>{b.brand}</strong> · {b.name}
                {b.barrelNumber ? (
                  <>
                    {" "}
                    · <span className="fg-phrase">Barrel {b.barrelNumber}</span>
                  </>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
