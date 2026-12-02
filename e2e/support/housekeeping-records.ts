import postgres from "postgres";
import { assertThrowawayDatabase } from "./tournament-field";

const connect = () => {
  assertThrowawayDatabase();
  return postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
};
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * Gives the admin account labels and bottles with details missing. Plain SQL, like the other seeds. Run `resetDatabase()`
 * first; refuses anything but a throwaway database. Every name starts "Mm " (labels) and every bottle carries a note
 * "mm-...", so a spec can find its own rows among the rest.
 *
 *   labels   Mm Msrp 01..10      Bourbon, proof 90, age 4, no MSRP                       <- MSRP only (ten rows: two windows)
 *            Mm Proof 1          Bourbon, MSRP 40, age 4, no proof                       <- Proof only
 *            Mm Age 1..3         Bourbon, MSRP and proof, no age                         <- Age only
 *            Mm Blanco           Tequila (blanco), MSRP and proof, no age                <- Age, months only (the form hides years)
 *            Mm Vodka            Vodka, MSRP, no proof... has proof, no age              <- never asked an age
 *            Mm Covered          Bourbon, no MSRP of its own, two vintages that both have one  <- not listed
 *   bottles  of label Mm Bottled (Bourbon, complete):
 *            mm-price-1, mm-price-2   bought, no price                                    <- Price paid
 *            mm-gift                  a gift, no price, no store                          <- no price or store asked
 *            mm-wish                  wishlist, no price                                  <- left out
 *            mm-store-1, mm-store-2   bought, price set, no store                         <- Store
 *            mm-date-1                price and store set, no date                        <- Date acquired
 *   stores   Mm Shop A, Mm Shop B
 */
export async function seedRecordsField(): Promise<void> {
  const sql = connect();
  try {
    const [owner] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    const cats = await sql<{ id: number; slug: string }[]>`SELECT id, slug FROM categories WHERE slug IN ('bourbon','tequila','vodka')`;
    const cat = Object.fromEntries(cats.map((row) => [row.slug, row.id]));
    if (!owner || !cat.bourbon || !cat.tequila || !cat.vodka) throw new Error("seedRecordsField: run db:reset first.");
    const [brand] = await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id) VALUES ('Mm Home', 'mm-home', ${owner.id}) RETURNING id`;

    const label = async (
      name: string,
      category: string,
      { msrp = 40, proof = 90, ageYears = null, tequilaClass = null }: { msrp?: number | null; proof?: number | null; ageYears?: number | null; tequilaClass?: string | null } = {},
    ) =>
      (
        await sql<{ id: number }[]>`
          INSERT INTO expressions (brand_id, category_id, name, slug, owner_id, msrp, proof, age_years, tequila_class)
          VALUES (${brand!.id}, ${cat[category]!}, ${name}, ${slug(`mm-${name}`)}, ${owner.id}, ${msrp}, ${proof}, ${ageYears}, ${tequilaClass}) RETURNING id`
      )[0]!.id;

    for (let i = 1; i <= 10; i++) await label(`Mm Msrp ${String(i).padStart(2, "0")}`, "bourbon", { msrp: null, ageYears: 4 });
    await label("Mm Proof 1", "bourbon", { proof: null, ageYears: 4 });
    for (let i = 1; i <= 3; i++) await label(`Mm Age ${i}`, "bourbon");
    await label("Mm Blanco", "tequila", { tequilaClass: "blanco" });
    await label("Mm Vodka", "vodka");
    const covered = await label("Mm Covered", "bourbon", { msrp: null, ageYears: 4 });
    await sql`INSERT INTO expression_releases (expression_id, name, position, msrp) VALUES (${covered}, '2023', 0, 70), (${covered}, '2024', 1, 75)`;

    const shopA = (await sql<{ id: number }[]>`INSERT INTO stores (owner_id, name, slug) VALUES (${owner.id}, 'Mm Shop A', 'mm-shop-a') RETURNING id`)[0]!.id;
    await sql`INSERT INTO stores (owner_id, name, slug) VALUES (${owner.id}, 'Mm Shop B', 'mm-shop-b')`;

    const bottled = await label("Mm Bottled", "bourbon", { ageYears: 4 });
    const bottle = (note: string, { price = 50, store = shopA as number | null, date = "2024-01-01" as string | null, acquisition = "purchase", status = "owned" } = {}) =>
      sql`INSERT INTO bottles (expression_id, owner_id, price_paid, store_id, date_acquired, acquisition, status, notes)
          VALUES (${bottled}, ${owner.id}, ${price}, ${store}, ${date}, ${acquisition}, ${status}, ${note})`;
    await bottle("mm-price-1", { price: null as unknown as number });
    await bottle("mm-price-2", { price: null as unknown as number });
    await bottle("mm-gift", { price: null as unknown as number, store: null, acquisition: "gift" });
    await bottle("mm-wish", { price: null as unknown as number, store: null, status: "wishlist", date: null });
    await bottle("mm-store-1", { store: null });
    await bottle("mm-store-2", { store: null });
    await bottle("mm-date-1", { date: null });
  } finally {
    await sql.end();
  }
}

/** The admin's label of this name, whole, or null once it is gone. */
export async function labelByName(name: string): Promise<Record<string, unknown> | null> {
  const sql = connect();
  try {
    const rows = await sql<Record<string, unknown>[]>`SELECT * FROM expressions WHERE name = ${name} AND owner_id = (SELECT id FROM users WHERE username = 'admin')`;
    return rows[0] ?? null;
  } finally {
    await sql.end();
  }
}

/** The admin's bottle carrying this note, whole, or null. */
export async function bottleByNote(note: string): Promise<Record<string, unknown> | null> {
  const sql = connect();
  try {
    const rows = await sql<Record<string, unknown>[]>`SELECT *, date_acquired::text AS date_acquired_text FROM bottles WHERE notes = ${note} AND owner_id = (SELECT id FROM users WHERE username = 'admin')`;
    return rows[0] ?? null;
  } finally {
    await sql.end();
  }
}

/** The id of a store of the admin's by name. */
export async function storeIdByName(name: string): Promise<number> {
  const sql = connect();
  try {
    const [row] = await sql<{ id: number }[]>`SELECT id FROM stores WHERE name = ${name} AND owner_id = (SELECT id FROM users WHERE username = 'admin')`;
    return row!.id;
  } finally {
    await sql.end();
  }
}

/** Sets a label's MSRP straight in the database, as another tab or the bulk editor would, for the stale-page case. */
export async function setLabelMsrp(name: string, msrp: number): Promise<void> {
  const sql = connect();
  try {
    await sql`UPDATE expressions SET msrp = ${msrp} WHERE name = ${name} AND owner_id = (SELECT id FROM users WHERE username = 'admin')`;
  } finally {
    await sql.end();
  }
}

/** How many of the admin's records are marked "Leave blank" under this tab and pill. */
export async function leftBlankCount(tab: "labels" | "bottles", field: string): Promise<number> {
  const sql = connect();
  try {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM housekeeping_dismissals
      WHERE owner_id = (SELECT id FROM users WHERE username = 'admin') AND scope = ${`missing:${tab}:${field}`}`;
    return row?.n ?? 0;
  } finally {
    await sql.end();
  }
}
