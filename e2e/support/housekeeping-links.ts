import postgres from "postgres";
import { assertThrowawayDatabase } from "./tournament-field";

const connect = () => {
  assertThrowawayDatabase();
  return postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
};
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * Gives the admin account labels with no distillery or mashbill, among brands whose other labels do or do not agree. Plain SQL,
 * like the other seeds. Run `resetDatabase()` first; refuses anything but a throwaway database. Brands start "Ml ".
 *
 *   Ml Wild      four Bourbons with distillery Ml Dist A and a 75/13/12 mashbill; label Target has neither   <- suggests both (4 of 4)
 *   Ml Split     three Bourbons with distilleries A, A, B; label Target has none                              <- siblings disagree
 *   Ml Few       two Bourbons with distillery A; label Target has none                                        <- too few
 *   Ml Mixed     three Bourbons with distillery A; a Rye label Target has none                                <- no same-category siblings
 *   Ml Sourced   a non-distiller producer: label Target has none                                              <- not asked for a distillery
 *   Ml Quiet     a Bourbon whose distillery is an undisclosed placeholder                                     <- asked for neither
 *   Ml Pair      four Bourbons with distillery A and the mashbill; label Target Linked has A but no mashbill    <- mashbill only; accepting it must keep A
 *   Every other label is complete (MSRP, proof, age), so only the pills under test list anything.
 */
export async function seedLinksField(): Promise<void> {
  const sql = connect();
  try {
    const [owner] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    const cats = await sql<{ id: number; slug: string }[]>`SELECT id, slug FROM categories WHERE slug IN ('bourbon','rye')`;
    const cat = Object.fromEntries(cats.map((row) => [row.slug, row.id]));
    if (!owner || !cat.bourbon || !cat.rye) throw new Error("seedLinksField: run db:reset first.");

    const distillery = async (name: string, disclosure = "named") =>
      (
        await sql<{ id: number }[]>`
          INSERT INTO distilleries (owner_id, name, slug, city, state, disclosure)
          VALUES (${owner.id}, ${name}, ${slug(`ml-${name}`)}, 'Frankfort', 'Kentucky', ${disclosure}) RETURNING id`
      )[0]!.id;
    const distA = await distillery("Ml Dist A");
    const distB = await distillery("Ml Dist B");
    const placeholder = await distillery("Undisclosed (Indiana) Ml", "undisclosed");

    const [mash] = await sql<{ id: number }[]>`INSERT INTO mashbills (owner_id) VALUES (${owner.id}) RETURNING id`;
    await sql`INSERT INTO mashbill_grains (mashbill_id, grain, percent, position) VALUES (${mash!.id}, 'Corn', 75, 0), (${mash!.id}, 'Rye', 13, 1), (${mash!.id}, 'Malted Barley', 12, 2)`;

    const brand = async (name: string, ndp = false) =>
      (await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id, is_ndp) VALUES (${name}, ${slug(`ml-${name}`)}, ${owner.id}, ${ndp}) RETURNING id`)[0]!.id;
    const label = async (brandId: number, name: string, category = "bourbon") =>
      (
        await sql<{ id: number }[]>`
          INSERT INTO expressions (brand_id, category_id, name, slug, owner_id, msrp, proof, age_years)
          VALUES (${brandId}, ${cat[category]!}, ${name}, ${slug(`ml-${brandId}-${name}`)}, ${owner.id}, 40, 90, 4) RETURNING id`
      )[0]!.id;
    const linkDistillery = (expressionId: number, distilleryId: number) => sql`INSERT INTO expression_distilleries (expression_id, distillery_id, position) VALUES (${expressionId}, ${distilleryId}, 0)`;
    const linkMashbill = (expressionId: number) => sql`INSERT INTO expression_mashbills (expression_id, mashbill_id, position) VALUES (${expressionId}, ${mash!.id}, 0)`;

    const wild = await brand("Ml Wild");
    for (let i = 1; i <= 4; i++) {
      const id = await label(wild, `Sibling ${i}`);
      await linkDistillery(id, distA);
      await linkMashbill(id);
    }
    await label(wild, "Target");

    const split = await brand("Ml Split");
    for (const [i, dist] of [distA, distA, distB].entries()) await linkDistillery(await label(split, `Sibling ${i + 1}`), dist);
    await label(split, "Target");

    const few = await brand("Ml Few");
    for (let i = 1; i <= 2; i++) await linkDistillery(await label(few, `Sibling ${i}`), distA);
    await label(few, "Target");

    const mixed = await brand("Ml Mixed");
    for (let i = 1; i <= 3; i++) await linkDistillery(await label(mixed, `Sibling ${i}`), distA);
    await label(mixed, "Target", "rye");

    const sourced = await brand("Ml Sourced", true);
    await label(sourced, "Target");

    const pair = await brand("Ml Pair");
    for (let i = 1; i <= 4; i++) {
      const id = await label(pair, `Sibling ${i}`);
      await linkDistillery(id, distA);
      await linkMashbill(id);
    }
    await linkDistillery(await label(pair, "Target Linked"), distA);

    const quiet = await brand("Ml Quiet");
    await linkDistillery(await label(quiet, "Hidden"), placeholder);
  } finally {
    await sql.end();
  }
}

/** The distilleries a label of the admin's has, in order, with whether each was inferred. */
export async function distilleryLinks(brandName: string, labelName: string): Promise<Array<{ name: string; inferred: boolean }>> {
  const sql = connect();
  try {
    return await sql<{ name: string; inferred: boolean }[]>`
      SELECT d.name, ed.is_inferred AS inferred FROM expression_distilleries ed
      JOIN distilleries d ON d.id = ed.distillery_id
      JOIN expressions e ON e.id = ed.expression_id
      JOIN brands b ON b.id = e.brand_id
      WHERE b.name = ${brandName} AND e.name = ${labelName} AND e.owner_id = (SELECT id FROM users WHERE username = 'admin')
      ORDER BY ed.position`;
  } finally {
    await sql.end();
  }
}

/** A label's mashbill links in order, with whether each is marked inferred. */
export async function mashbillLinks(brandName: string, labelName: string): Promise<Array<{ name: string; inferred: boolean }>> {
  const sql = connect();
  try {
    return await sql<{ name: string; inferred: boolean }[]>`
      SELECT m.name, em.is_inferred AS inferred FROM expression_mashbills em
      JOIN mashbills m ON m.id = em.mashbill_id
      JOIN expressions e ON e.id = em.expression_id
      JOIN brands b ON b.id = e.brand_id
      WHERE b.name = ${brandName} AND e.name = ${labelName} AND e.owner_id = (SELECT id FROM users WHERE username = 'admin')
      ORDER BY em.position`;
  } finally {
    await sql.end();
  }
}

/** How many mashbills a label of the admin's has. */
export async function mashbillCount(brandName: string, labelName: string): Promise<number> {
  const sql = connect();
  try {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM expression_mashbills em
      JOIN expressions e ON e.id = em.expression_id
      JOIN brands b ON b.id = e.brand_id
      WHERE b.name = ${brandName} AND e.name = ${labelName} AND e.owner_id = (SELECT id FROM users WHERE username = 'admin')`;
    return row?.n ?? 0;
  } finally {
    await sql.end();
  }
}

/** How many of the admin's records are marked "Leave blank" under the Labels tab and this pill. */
export async function leftBlankLinks(field: "mashbill" | "distillery"): Promise<number> {
  const sql = connect();
  try {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM housekeeping_dismissals
      WHERE owner_id = (SELECT id FROM users WHERE username = 'admin') AND scope = ${`missing:labels:${field}`}`;
    return row?.n ?? 0;
  } finally {
    await sql.end();
  }
}
