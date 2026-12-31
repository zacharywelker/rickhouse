import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { backfillMashbillStyles } from "../backfill";

/**
 * Migration 0065 on rows shaped as release 0064 left them. Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a local
 * database on a server where this test may create and drop a database of its own (the name contains "test").
 */
const url = process.env.TOURNAMENT_TEST_DATABASE_URL;

const statements = (file: string) =>
  readFileSync(file, "utf8")
    .split("--> statement-breakpoint")
    .map((part) => part.trim())
    .filter(Boolean);

const BUILT_IN = [
  ["High Rye", "rye-recipe-bourbon", "high-rye"],
  ["Low Rye", "rye-recipe-bourbon", "traditional-rye"],
  ["Wheated", "wheated-bourbon", null],
  ["High Wheat", "wheated-bourbon", "high-wheat"],
  ["Four Grain", "four-grain-bourbon", null],
] as const;

describe.skipIf(!url)("migration 0065 on mashbills as release 0064 left them", () => {
  const dbName = `rickhouse_mashstyles_up_test_${Math.random().toString(36).slice(2, 8)}`;
  const folder = mkdtempSync(join(tmpdir(), "mashstyles-migrations-"));
  let admin: ReturnType<typeof postgres>;
  let sql: ReturnType<typeof postgres>;
  const accounts: number[] = [];
  const ids = new Map<string, number>();

  const recipe = async (owner: number, key: string, values: { name?: string; style?: string; isSecret?: boolean; isGeneric?: boolean }, grains: [string, number][] = []) => {
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO mashbills (owner_id, name, style, is_secret, is_generic)
      VALUES (${owner}, ${values.name ?? null}, ${values.style ?? null}, ${values.isSecret ?? false}, ${values.isGeneric ?? false}) RETURNING id`;
    // One statement: the 100% check runs at commit.
    if (grains.length > 0) await sql`INSERT INTO mashbill_grains ${sql(grains.map(([grain, percent], position) => ({ mashbill_id: row!.id, grain, percent, position })))}`;
    ids.set(`${owner}:${key}`, row!.id);
  };
  const read = async (owner: number, key: string) =>
    (await sql<{ family: string | null; level: string | null; picked: boolean }[]>`
      SELECT style_family AS family, style_level AS level, style_picked AS picked FROM mashbills WHERE id = ${ids.get(`${owner}:${key}`)!}`)[0]!;

  beforeAll(async () => {
    // Every migration up to and including 0064, by a copy of the folder whose journal stops there.
    cpSync("./drizzle", folder, { recursive: true });
    const journalFile = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { idx: number }[] };
    journal.entries = journal.entries.filter((entry) => entry.idx <= 64);
    writeFileSync(journalFile, JSON.stringify(journal));

    const adminUrl = new URL(url!);
    adminUrl.pathname = "/postgres";
    admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    const own = new URL(url!);
    own.pathname = `/${dbName}`;
    sql = postgres(own.toString(), { max: 1, onnotice: () => {} });
    await sql.unsafe("CREATE EXTENSION IF NOT EXISTS citext");
    await migrate(drizzle(sql), { migrationsFolder: folder });
    expect(await sql`SELECT 1 FROM information_schema.columns WHERE table_name = 'mashbills' AND column_name = 'style_family'`).toHaveLength(0);

    for (const n of ["a", "b"]) {
      // Creating a user fires the trigger that seeds the five built-in Generic mashbills.
      const [user] = await sql<{ id: number }[]>`INSERT INTO users (name, email, username) VALUES (${n}, ${`${n}@example.test`}, ${`up-${n}`}) RETURNING id`;
      const owner = user!.id;
      accounts.push(owner);
      await recipe(owner, "renamed", { name: "Smoky Special", style: "High Rye", isGeneric: true });
      await recipe(owner, "low-rye-secret", { name: "Mystery (Low Rye)", style: "Low Rye", isSecret: true });
      await recipe(owner, "high-rye-secret", { name: "Mystery (High Rye)", style: "High Rye", isSecret: true }, [["Corn", 78], ["Rye", 10], ["Malted Barley", 12]]);
      await recipe(owner, "plain", {}, [["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]);
    }
    // Where a second run starts from: 0065, then the recalculation the app runs on every start.
    for (const statement of statements("./drizzle/0065_mashbill_styles.sql")) await sql.unsafe(statement);
  }, 180_000);

  afterAll(async () => {
    await sql?.end();
    if (admin) {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await admin.end();
    }
    rmSync(folder, { recursive: true, force: true });
  });

  it("reaches the right style for every kind of row in both accounts, and a second run changes nothing", async () => {
    expect(await backfillMashbillStyles(drizzle(sql))).toBeGreaterThan(0);
    for (const owner of accounts) {
      const generics = await sql<{ name: string; family: string; level: string | null; picked: boolean }[]>`
        SELECT name::text AS name, style_family AS family, style_level AS level, style_picked AS picked
          FROM mashbills WHERE owner_id = ${owner} AND is_generic AND name <> 'Smoky Special' ORDER BY name`;
      expect(generics).toEqual(
        [...BUILT_IN].sort(([a], [b]) => a.localeCompare(b)).map(([name, family, level]) => ({ name, family, level, picked: true })),
      );
      expect(await read(owner, "renamed")).toEqual({ family: "unknown", level: null, picked: false });
      expect(await read(owner, "low-rye-secret")).toEqual({ family: "rye-recipe-bourbon", level: "traditional-rye", picked: true });
      expect(await read(owner, "high-rye-secret")).toEqual({ family: "rye-recipe-bourbon", level: "traditional-rye", picked: false });
      expect(await read(owner, "plain")).toEqual({ family: "rye-recipe-bourbon", level: "medium-rye", picked: false });
    }
    expect(await backfillMashbillStyles(drizzle(sql))).toBe(0);
  });
});
