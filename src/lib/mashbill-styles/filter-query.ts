import "server-only";
import { eq, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { expressionMashbills, expressions, mashbills } from "@/db/schema";
import { FAMILIES } from "./catalog";
import { STYLE_TOKEN_ORDER, parseStyleTokens, type StyleToken } from "./filter";

/**
 * True for a label (by the given expression id column) with a mashbill matching any token; undefined for no tokens.
 * Tokens are bound parameters. The inner tables are aliased so the outer column cannot be mistaken for an inner one.
 * Pass a column from a select with a join (or a fully written SQL), since Drizzle drops the table name from a column in a one-table select.
 */
export function styleClause(expressionId: SQL | AnyColumn, tokens: readonly StyleToken[]): SQL | undefined {
  const valid = parseStyleTokens(tokens.join(","));
  if (valid.length === 0) return undefined;
  const tests = valid.map((token) => {
    // Unknown is a linked mashbill that is calculated as unknown or not calculated yet.
    if (token === "unknown") return sql`(ms.style_family = 'unknown' OR ms.style_family IS NULL)`;
    const [family, style] = token.split("/");
    return style === undefined ? sql`ms.style_family = ${family}` : sql`(ms.style_family = ${family} AND ms.style_level = ${style})`;
  });
  return sql`EXISTS (
    SELECT 1 FROM expression_mashbills ems
      JOIN mashbills ms ON ms.id = ems.mashbill_id
     WHERE ems.expression_id = ${expressionId}
       AND (${sql.join(tests, sql` OR `)})
  )`;
}

export type StyleFacet = { token: StyleToken; count: number };

/** The families and styles on this account's labels, in catalog order, with how many labels have each. */
export async function styleFacets(ownerId: number): Promise<StyleFacet[]> {
  const rows = await db
    .select({
      family: mashbills.styleFamily,
      style: mashbills.styleLevel,
      labels: sql<number[]>`array_agg(DISTINCT ${expressionMashbills.expressionId})`,
    })
    .from(expressionMashbills)
    .innerJoin(expressions, eq(expressions.id, expressionMashbills.expressionId))
    .innerJoin(mashbills, eq(mashbills.id, expressionMashbills.mashbillId))
    .where(eq(expressions.ownerId, ownerId))
    .groupBy(mashbills.styleFamily, mashbills.styleLevel);

  const labelsBy = new Map<StyleToken, Set<number>>();
  const add = (token: StyleToken, ids: number[]) => {
    const set = labelsBy.get(token) ?? new Set<number>();
    for (const id of ids) set.add(id);
    labelsBy.set(token, set);
  };
  for (const { family, style, labels } of rows) {
    const known = FAMILIES.find((f) => f.key === family);
    if (!known) {
      add("unknown", labels);
      continue;
    }
    add(known.key, labels);
    if (style !== null && known.styles.some((s) => s.key === style)) add(`${known.key}/${style}`, labels);
  }
  return STYLE_TOKEN_ORDER.filter((token) => labelsBy.has(token)).map((token) => ({ token, count: labelsBy.get(token)!.size }));
}
