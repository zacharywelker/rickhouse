import postgres from "postgres";
import { assertThrowawayDatabase } from "./tournament-field";

const connect = () => {
  assertThrowawayDatabase();
  return postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
};

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * Gives the admin account brands with labels that look like the same thing entered twice, plus a label that shares a
 * name across brands. Plain SQL, like the other seeds. Run `resetDatabase()` first; refuses anything but a throwaway
 * database.
 *
 *   brand "Lbl Home"   Zed Reserve (proof 100, 2 bottles), Zed Reserve Bourbon (proof 101, msrp 55, 1 bottle, older name
 *                      "Zed Old"), Quill 10, Quill 12
 *   brand "Lbl Away"   Zed Reserve (same name, different brand; must never pair with Lbl Home's)
 *   brand "Lbl Twin"   Fable Cask / Fable Casks, no bottles
 *   brand "Lbl Stale"  Echo Rye / Echo Rye Straight, one bottle each
 */
export async function seedLabelsField(): Promise<void> {
  const sql = connect();
  try {
    const [owner] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    const [category] = await sql<{ id: number }[]>`SELECT id FROM categories WHERE name = 'Bourbon' LIMIT 1`;
    if (!owner || !category) throw new Error("seedLabelsField: run db:reset first (no admin or no Bourbon category).");

    const brand = async (name: string) =>
      (await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id) VALUES (${name}, ${slug(`lbl-${name}`)}, ${owner.id}) RETURNING id`)[0]!.id;
    const label = async (
      brandId: number,
      name: string,
      { proof = null, msrp = null, bottles = 0 }: { proof?: number | null; msrp?: number | null; bottles?: number } = {},
    ) => {
      const [row] = await sql<{ id: number }[]>`
        INSERT INTO expressions (brand_id, category_id, name, slug, owner_id, proof, msrp)
        VALUES (${brandId}, ${category.id}, ${name}, ${slug(`lbl-${brandId}-${name}`)}, ${owner.id}, ${proof}, ${msrp})
        RETURNING id`;
      for (let i = 0; i < bottles; i++) await sql`INSERT INTO bottles (expression_id, owner_id) VALUES (${row!.id}, ${owner.id})`;
      return row!.id;
    };

    const home = await brand("Lbl Home");
    await label(home, "Zed Reserve", { proof: 100, bottles: 2 });
    const bourbon = await label(home, "Zed Reserve Bourbon", { proof: 101, msrp: 55, bottles: 1 });
    await sql`INSERT INTO expression_names (expression_id, name, position) VALUES (${bourbon}, ${"Zed Old"}, 0)`;
    await label(home, "Quill 10");
    await label(home, "Quill 12");

    const away = await brand("Lbl Away");
    await label(away, "Zed Reserve");

    const twin = await brand("Lbl Twin");
    await label(twin, "Fable Cask");
    await label(twin, "Fable Casks");

    const stale = await brand("Lbl Stale");
    await label(stale, "Echo Rye", { bottles: 1 });
    await label(stale, "Echo Rye Straight", { bottles: 1 });
  } finally {
    await sql.end();
  }
}

/** The admin's label of this name under this brand, or null once it is gone. */
export async function labelRow(
  brand: string,
  name: string,
): Promise<{ id: number; proof: string | null; msrp: string | null; upc: string | null } | null> {
  const sql = connect();
  try {
    const rows = await sql<{ id: number; proof: string | null; msrp: string | null; upc: string | null }[]>`
      SELECT e.id, e.proof, e.msrp, e.upc FROM expressions e
      JOIN brands b ON b.id = e.brand_id
      WHERE b.name = ${brand} AND e.name = ${name} AND e.owner_id = (SELECT id FROM users WHERE username = 'admin')`;
    return rows[0] ?? null;
  } finally {
    await sql.end();
  }
}

/** How many bottles sit on the admin's label of this name under this brand; 0 once the label is gone. */
export async function bottleCount(brand: string, name: string): Promise<number> {
  const sql = connect();
  try {
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM bottles bt
      JOIN expressions e ON e.id = bt.expression_id
      JOIN brands b ON b.id = e.brand_id
      WHERE b.name = ${brand} AND e.name = ${name} AND e.owner_id = (SELECT id FROM users WHERE username = 'admin')`;
    return rows[0]?.n ?? 0;
  } finally {
    await sql.end();
  }
}

/** The older names the admin's label of this name under this brand carries, ordered by name. */
export async function olderNames(brand: string, name: string): Promise<string[]> {
  const sql = connect();
  try {
    const rows = await sql<{ name: string }[]>`
      SELECT n.name FROM expression_names n
      JOIN expressions e ON e.id = n.expression_id
      JOIN brands b ON b.id = e.brand_id
      WHERE b.name = ${brand} AND e.name = ${name} AND e.owner_id = (SELECT id FROM users WHERE username = 'admin')
      ORDER BY n.name`;
    return rows.map((row) => row.name);
  } finally {
    await sql.end();
  }
}

/** The label merge log, newest first. */
export async function labelMergeLog(): Promise<Array<{ survivor_name: string; removed_name: string; moved: Array<{ label: string; count: number }>; adopted: string[] }>> {
  const sql = connect();
  try {
    return await sql`SELECT survivor_name, removed_name, moved, adopted FROM housekeeping_merges WHERE kind = 'labels' ORDER BY id DESC`;
  } finally {
    await sql.end();
  }
}
