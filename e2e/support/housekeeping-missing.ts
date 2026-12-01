import postgres from "postgres";
import { assertThrowawayDatabase } from "./tournament-field";

const connect = () => {
  assertThrowawayDatabase();
  return postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
};
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * Gives the admin account records with details missing. Plain SQL, like the other seeds. Run `resetDatabase()` first;
 * refuses anything but a throwaway database. Every name starts "Ms " so a spec can find its own rows among the rest.
 *
 *   distilleries  Ms Dist 01..10 (US, named, no place and no DSP number)              <- Location (10 rows, two windows) and DSP / NOM
 *                 Ms Placed (Frankfort, DSP number, notes, founded, a company)         <- listed nowhere; the round-trip check
 *                 Ms Nodsp (Bardstown, no number)                                      <- DSP / NOM only
 *                 Ms Tequila (Mexico, Tequila, no NOM number)                          <- DSP / NOM only
 *                 Ms Highland (Scotland, no place)                                     <- Location only (Scotland has no number)
 *                 Ms Mystery (an undisclosed placeholder)                              <- neither
 *   finishes      Ms Fin 1..3 (type Other, Fin 1 with notes), Ms Port (wine)
 *   stores        Ms Store 1..3 (no place, Store 1 with a link and notes), Ms Web (online), Ms Chicago (Chicago)
 */
export async function seedMissingField(): Promise<void> {
  const sql = connect();
  try {
    const [owner] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    if (!owner) throw new Error("seedMissingField: run db:reset first (no admin).");
    const [company] = await sql<{ id: number }[]>`
      INSERT INTO companies (owner_id, name, slug) VALUES (${owner.id}, 'Ms Company', 'ms-company') RETURNING id`;

    const distillery = (
      name: string,
      { country = "USA", city = null, state = null, dsp = null, nom = null, disclosure = "named", notes = null, founded = null, companyId = null }:
        { country?: string; city?: string | null; state?: string | null; dsp?: string | null; nom?: string | null; disclosure?: string; notes?: string | null; founded?: number | null; companyId?: number | null } = {},
    ) => sql`
      INSERT INTO distilleries (owner_id, name, slug, country, city, state, dsp_number, nom_number, disclosure, notes, founded, company_id)
      VALUES (${owner.id}, ${name}, ${slug(`ms-${name}`)}, ${country}, ${city}, ${state}, ${dsp}, ${nom}, ${disclosure}, ${notes}, ${founded}, ${companyId})`;
    for (let i = 1; i <= 10; i++) await distillery(`Ms Dist ${String(i).padStart(2, "0")}`);
    await distillery("Ms Placed", { city: "Frankfort", state: "Kentucky", dsp: "DSP-KY-1", notes: "Keep me", founded: 1870, companyId: company!.id });
    await distillery("Ms Nodsp", { city: "Bardstown", state: "Kentucky" });
    await distillery("Ms Tequila", { country: "Mexico", city: "Tequila" });
    await distillery("Ms Highland", { country: "Scotland" });
    await distillery("Ms Mystery", { disclosure: "undisclosed" });

    for (let i = 1; i <= 3; i++) {
      await sql`INSERT INTO finishes (owner_id, name, slug, finish_type, notes) VALUES (${owner.id}, ${`Ms Fin ${i}`}, ${`ms-fin-${i}`}, 'other', ${i === 1 ? "Toasted" : null})`;
    }
    await sql`INSERT INTO finishes (owner_id, name, slug, finish_type) VALUES (${owner.id}, 'Ms Port', 'ms-port', 'wine')`;

    for (let i = 1; i <= 3; i++) {
      await sql`INSERT INTO stores (owner_id, name, slug, url, notes) VALUES (${owner.id}, ${`Ms Store ${i}`}, ${`ms-store-${i}`}, ${i === 1 ? "https://example.com" : null}, ${i === 1 ? "Back room" : null})`;
    }
    await sql`INSERT INTO stores (owner_id, name, slug, is_online) VALUES (${owner.id}, 'Ms Web', 'ms-web', true)`;
    await sql`INSERT INTO stores (owner_id, name, slug, city, state) VALUES (${owner.id}, 'Ms Chicago', 'ms-chicago', 'Chicago', 'Illinois')`;
  } finally {
    await sql.end();
  }
}

type Table = "distilleries" | "finishes" | "stores";

/** The admin's row of this name, whole, or null once it is gone. */
export async function missingRow(table: Table, name: string): Promise<Record<string, unknown> | null> {
  const sql = connect();
  try {
    const rows = await sql<Record<string, unknown>[]>`
      SELECT * FROM ${sql(table)} WHERE name = ${name} AND owner_id = (SELECT id FROM users WHERE username = 'admin')`;
    return rows[0] ?? null;
  } finally {
    await sql.end();
  }
}

/** How many of the admin's records are marked "Leave blank" under this tab and pill. */
export async function leftBlank(tab: Table, field: string): Promise<number> {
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

/** Writes a value straight into the database, as another tab or the admin form would, for the stale-page case. */
export async function setDistilleryPlace(name: string, city: string): Promise<void> {
  const sql = connect();
  try {
    await sql`UPDATE distilleries SET city = ${city} WHERE name = ${name} AND owner_id = (SELECT id FROM users WHERE username = 'admin')`;
  } finally {
    await sql.end();
  }
}
