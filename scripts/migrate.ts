/**
 * Applies the Drizzle migrations in ./drizzle, then (optionally) seeds.
 * Run by the container entrypoint on every start; migrations are idempotent.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { backfillMashbillStyles } from "../src/lib/mashbill-styles/backfill";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set");
}

async function main(): Promise<void> {
  const sql = postgres(url as string, { max: 1, onnotice: () => {} });
  try {
    // citext is used by nearly every name column; the migrations assume it.
    await sql.unsafe("CREATE EXTENSION IF NOT EXISTS citext");
    const db = drizzle(sql);
    await migrate(db, { migrationsFolder: "./drizzle" });
    console.log("migrations applied");
    const styled = await backfillMashbillStyles(db);
    if (styled > 0) console.log(`recalculated the style of ${styled} mashbills`);
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
