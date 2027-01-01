import "server-only";
import { eq, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { expressionMashbills, expressions, mashbills } from "@/db/schema";
import { FAMILIES, UNKNOWN, readAssignment } from "./catalog";
import { NO_STYLE, STYLE_TOKEN_ORDER, parseStyleTokens, type StyleToken } from "./filter";

const list = (keys: readonly string[]) => sql.join(keys.map((key) => sql`${key}`), sql`, `);
const stylesOf = (family: string) => FAMILIES.find((f) => f.key === family)?.styles.map((s) => s.key) ?? [];
/** A stored style that readAssignment accepts under the family: none, or one of its styles. */
const levelIsValid = (family: string) => (stylesOf(family).length > 0 ? sql`(ms.style_level IS NULL OR ms.style_level IN (${list(stylesOf(family))}))` : sql`ms.style_level IS NULL`);

/**
 * True for a label (by the given expression id column) with a mashbill matching any token; undefined for no tokens.
 * Tokens and catalog keys are bound parameters, and the inner tables are aliased so the outer column cannot be
 * mistaken for an inner one. A stored family or style that readAssignment would not accept counts as Unknown here too,
 * so the filter, the counts and the catalog agree.
 * A column interpolated into this fragment printed with its table name in a joined select, a view's one-table select and a
 * plain table's one-table select (read in the generated SQL), so the outer column is never bare.
 */
export function styleClause(expressionId: SQL | AnyColumn, tokens: readonly StyleToken[]): SQL | undefined {
  const valid = parseStyleTokens(tokens.join(","));
  if (valid.length === 0) return undefined;
  const tests = valid.map((token) => {
    const [family, style] = token.split("/") as [string, string | undefined];
    if (token === "unknown") {
      const unknownWithStyle = FAMILIES.map((f) =>
        stylesOf(f.key).length > 0
          ? sql`(ms.style_family = ${f.key} AND ms.style_level IS NOT NULL AND ms.style_level NOT IN (${list(stylesOf(f.key))}))`
          : sql`(ms.style_family = ${f.key} AND ms.style_level IS NOT NULL)`,
      );
      return sql`(ms.style_family = ${UNKNOWN.family} OR ms.style_family IS NULL OR ms.style_family NOT IN (${list(FAMILIES.map((f) => f.key))}) OR ${sql.join(unknownWithStyle, sql` OR `)})`;
    }
    if (style === undefined) return sql`(ms.style_family = ${family} AND ${levelIsValid(family)})`;
    if (style === NO_STYLE) return sql`(ms.style_family = ${family} AND ms.style_level IS NULL)`;
    return sql`(ms.style_family = ${family} AND ms.style_level = ${style})`;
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
    // readAssignment decides what a stored pair is, as it does everywhere else.
    const assignment = readAssignment(family, style);
    if (assignment.family === "unknown") {
      add("unknown", labels);
      continue;
    }
    add(assignment.family, labels);
    if (assignment.style !== null) add(`${assignment.family}/${assignment.style}`, labels);
    else if (stylesOf(assignment.family).length > 0) add(`${assignment.family}/${NO_STYLE}`, labels);
  }
  return STYLE_TOKEN_ORDER.filter((token) => labelsBy.has(token)).map((token) => ({ token, count: labelsBy.get(token)!.size }));
}
