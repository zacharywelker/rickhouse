import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/**
 * Migration 0066 on rows shaped as release 0065 left them, then its undo script. Opt-in: needs TOURNAMENT_TEST_DATABASE_URL
 * naming a local database on a server where this test may create and drop a database of its own (the name contains "test").
 */
const url = process.env.TOURNAMENT_TEST_DATABASE_URL;

const statements = (file: string) =>
  readFileSync(file, "utf8")
    .split("--> statement-breakpoint")
    .map((part) => part.trim())
    .filter(Boolean);

type Kind = "secret-grains" | "secret-partial-grains" | "secret-bare" | "generic" | "partial-grains" | "plain";
const KINDS: Kind[] = ["secret-grains", "secret-partial-grains", "secret-bare", "generic", "partial-grains", "plain"];
// The label's link to a Secret mashbill with grains is marked inferred whether or not it is also Partial; no other link is.
const EXPECTED: Record<Kind, boolean> = { "secret-grains": true, "secret-partial-grains": true, "secret-bare": false, generic: false, "partial-grains": false, plain: false };

describe.skipIf(!url)("migration 0066 on links as release 0065 left them", () => {
  const dbName = `rickhouse_mashinfer_up_test_${Math.random().toString(36).slice(2, 8)}`;
  let folder: string | null = null;
  let admin: ReturnType<typeof postgres>;
  let sql: ReturnType<typeof postgres>;
  const accounts: number[] = [];
  const labels = new Map<string, number>();
  const mashbillOf = new Map<string, number>();

  const column = async (name: string) =>
    sql<{ is_nullable: string }[]>`SELECT is_nullable FROM information_schema.columns WHERE table_name = ${name.split(".")[0]!} AND column_name = ${name.split(".")[1]!}`;

  beforeAll(async () => {
    // Every migration up to and including 0065, by a copy of the folder whose journal stops there.
    folder = mkdtempSync(join(tmpdir(), "mashinfer-migrations-"));
    cpSync("./drizzle", folder, { recursive: true });
    const journalFile = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { idx: number }[] };
    journal.entries = journal.entries.filter((entry) => entry.idx <= 65);
    writeFileSync(journalFile, JSON.stringify(journal));

    const adminUrl = new URL(url!);
    adminUrl.pathname = "/postgres";
    admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    const own = new URL(url!);
    own.pathname = `/${dbName}`;
    sql = postgres(own.toString(), { max: 1, onnotice: () => {} });
    // The first write is below this: only the database this test just made.
    expect((await sql<{ db: string }[]>`SELECT current_database() AS db`)[0]!.db).toBe(dbName);
    expect(dbName).toContain("test");
    await sql.unsafe("CREATE EXTENSION IF NOT EXISTS citext");
    await migrate(drizzle(sql), { migrationsFolder: folder });
    expect(await column("expression_mashbills.is_inferred")).toHaveLength(0);

    const [category] = await sql<{ id: number }[]>`INSERT INTO categories (name, slug, field_group) VALUES ('Test Bourbon', 'test-bourbon', 'whiskey') RETURNING id`;
    for (const n of ["a", "b"]) {
      // Creating a user fires the trigger that seeds the five built-in Generic mashbills.
      const [user] = await sql<{ id: number }[]>`INSERT INTO users (name, email, username) VALUES (${n}, ${`${n}@example.test`}, ${`inf-${n}`}) RETURNING id`;
      const owner = user!.id;
      accounts.push(owner);
      const [brand] = await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id) VALUES (${`Brand ${n}`}, ${`brand-${n}`}, ${owner}) RETURNING id`;
      for (const kind of KINDS) {
        const [mb] = await sql<{ id: number }[]>`
          INSERT INTO mashbills (owner_id, name, style, is_secret, is_generic, is_partial, style_family, style_level, style_picked)
          VALUES (${owner}, ${`${kind} ${n}`}, ${kind === "generic" ? "High Rye" : null}, ${kind.startsWith("secret")}, ${kind === "generic"}, ${kind.includes("partial")},
                  ${kind === "plain" ? "rye-recipe-bourbon" : "unknown"}, ${kind === "plain" ? "medium-rye" : null}, ${kind === "generic"}) RETURNING id`;
        // One statement: the 100% check runs at commit. A partial recipe may fall short of 100.
        const grains: [string, number][] = kind === "partial-grains" || kind === "secret-partial-grains" ? [["Corn", 60]] : kind === "plain" ? [["Corn", 75], ["Rye", 21], ["Malted Barley", 4]] : kind === "secret-grains" ? [["Corn", 78], ["Rye", 10], ["Malted Barley", 12]] : [];
        if (grains.length > 0) await sql`INSERT INTO mashbill_grains ${sql(grains.map(([grain, percent], position) => ({ mashbill_id: mb!.id, grain, percent, position })))}`;
        const [label] = await sql<{ id: number }[]>`INSERT INTO expressions (brand_id, category_id, name, slug, owner_id) VALUES (${brand!.id}, ${category!.id}, ${`${kind} label ${n}`}, ${`${kind}-${n}`}, ${owner}) RETURNING id`;
        await sql`INSERT INTO expression_mashbills (expression_id, mashbill_id, share_pct) VALUES (${label!.id}, ${mb!.id}, 100)`;
        labels.set(`${owner}:${kind}`, label!.id);
        mashbillOf.set(`${owner}:${kind}`, mb!.id);
      }
    }
    await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  }, 180_000);

  afterAll(async () => {
    await sql?.end();
    if (admin) {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await admin.end();
    }
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  it("marks a link to a Secret mashbill with grains as inferred, and no other kind, in both accounts", async () => {
    for (const owner of accounts) {
      for (const kind of KINDS) {
        const [row] = await sql<{ is_inferred: boolean }[]>`SELECT is_inferred FROM expression_mashbills WHERE expression_id = ${labels.get(`${owner}:${kind}`)!}`;
        expect({ kind, inferred: row!.is_inferred }).toEqual({ kind, inferred: EXPECTED[kind] });
      }
    }
  });

  it("drops mashbills.style and leaves the calculated style alone", async () => {
    expect(await column("mashbills.style")).toHaveLength(0);
    for (const owner of accounts) {
      const [secret] = await sql<{ f: string; l: string | null; p: boolean }[]>`SELECT style_family AS f, style_level AS l, style_picked AS p FROM mashbills WHERE id = ${mashbillOf.get(`${owner}:secret-grains`)!}`;
      expect(secret).toEqual({ f: "unknown", l: null, p: false });
      const [plain] = await sql<{ f: string; l: string | null; p: boolean }[]>`SELECT style_family AS f, style_level AS l, style_picked AS p FROM mashbills WHERE id = ${mashbillOf.get(`${owner}:plain`)!}`;
      expect(plain).toEqual({ f: "rye-recipe-bourbon", l: "medium-rye", p: false });
      const [generic] = await sql<{ p: boolean }[]>`SELECT style_picked AS p FROM mashbills WHERE id = ${mashbillOf.get(`${owner}:generic`)!}`;
      expect(generic).toEqual({ p: true });
    }
  });

  it("is undone by its script, which leaves a nullable style column and still gives a new account its five Generic mashbills", async () => {
    for (const statement of statements("./drizzle/rollback/0066_inferred_mashbills_down.sql")) await sql.unsafe(statement);
    expect(await column("expression_mashbills.is_inferred")).toHaveLength(0);
    expect((await column("mashbills.style")).map((c) => c.is_nullable)).toEqual(["YES"]);
    const [user] = await sql<{ id: number }[]>`INSERT INTO users (name, email, username) VALUES ('c', 'c@example.test', 'inf-c') RETURNING id`;
    const generics = await sql<{ name: string }[]>`SELECT name::text AS name FROM mashbills WHERE owner_id = ${user!.id} AND is_generic ORDER BY name`;
    expect(generics.map((g) => g.name)).toEqual(["Four Grain", "High Rye", "High Wheat", "Low Rye", "Wheated"]);
    // Forget that 0066 ran, as the undo script's header says, and upgrade again through Drizzle with the full folder.
    const forget = readFileSync("./drizzle/rollback/0066_inferred_mashbills_down.sql", "utf8").match(/^--\s+(DELETE FROM drizzle\.__drizzle_migrations WHERE created_at = 1798690000000;)$/m);
    expect(forget).not.toBeNull();
    expect(await sql.unsafe(forget![1]!)).toHaveLength(0);
    await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
    expect(await column("expression_mashbills.is_inferred")).toHaveLength(1);
    expect(await column("mashbills.style")).toHaveLength(0);
    for (const owner of accounts) {
      for (const kind of KINDS) {
        const [row] = await sql<{ is_inferred: boolean }[]>`SELECT is_inferred FROM expression_mashbills WHERE expression_id = ${labels.get(`${owner}:${kind}`)!}`;
        expect({ kind, inferred: row!.is_inferred }).toEqual({ kind, inferred: EXPECTED[kind] });
      }
    }
  });
});
