import postgres from "postgres";

/** Refuses anything but a throwaway database: no query string (the driver would let `?database=` override the name), and a name containing scratch, test, proto or tourney. */
function disposableUrl(): { url: string; name: string } {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const parsed = new URL(url);
  const name = parsed.pathname.slice(1);
  if (parsed.search !== "") throw new Error("Refusing a DATABASE_URL with a query string");
  if (!/(scratch|test|proto|tourney)/.test(name)) {
    throw new Error(`Refusing to touch "${name}": the database name must contain scratch, test, proto or tourney.`);
  }
  return { url, name };
}

/** Call before anything that writes (including resetDatabase, whose fallback URL is the real database). */
export function assertDisposableDatabase(): void {
  disposableUrl();
}

/**
 * Seeds the admin account with an American whiskey and a rum label (plus an unowned label, and one bottle-less "Wheel ..." label per
 * other flavor wheel: Scotch, agave, cognac, gin, and a vodka with no wheel), one open bottle of the first label (and a
 * single-barrel Binny's pick of it, and one closed bottle of the second label) and 35 tastings,
 * one every five days back from today (so newest-first has several months and 2 pages at size 30). The oldest tasting
 * is of "Review Focus 2". Every seventh tasting has no rating; even-numbered Review Focus 1 pours name the bottle.
 */
export async function seedJournal(): Promise<void> {
  const { url, name } = disposableUrl();
  const sql = postgres(url, { max: 1, database: name, onnotice: () => {} });
  try {
    const [admin] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    if (!admin) throw new Error("seedJournal: no admin user (run the reset first)");
    const category = async (group: string, slug: string) => {
      const [row] = await sql<{ id: number }[]>`SELECT id FROM categories WHERE field_group = ${group} ORDER BY (slug = ${slug}) DESC, id LIMIT 1`;
      if (!row) throw new Error(`seedJournal: no ${group} category`);
      return row.id;
    };
    const whiskey = await category("whiskey", "bourbon");
    const rum = await category("rum", "rum");
    const scotch = await category("whiskey", "scotch");
    const tequila = await category("agave", "tequila");
    const cognac = await category("brandy", "cognac");
    const gin = await category("gin", "gin");
    const vodka = await category("vodka", "vodka");

    const brands = new Map<string, number>();
    const label = async (brand: string, name: string, categoryId: number) => {
      const slug = name.toLowerCase().replace(/\W+/g, "-");
      let brandId = brands.get(brand);
      if (brandId === undefined) {
        const [b] = await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id) VALUES (${brand}, ${`b-${brands.size}-${slug}`}, ${admin.id}) RETURNING id`;
        brandId = b!.id;
        brands.set(brand, brandId);
      }
      const [e] = await sql<{ id: number }[]>`INSERT INTO expressions (brand_id, category_id, name, slug, owner_id) VALUES (${brandId}, ${categoryId}, ${name}, ${`e-${slug}`}, ${admin.id}) RETURNING id`;
      return e!.id;
    };
    const labels = [
      await label("Copper Lantern", "Review Focus 1", whiskey),
      await label("Copper Lantern", "Review Focus 2", whiskey),
      await label("Island Glass", "Review Island", rum),
    ];
    // An unowned label (no bottle) a search can find.
    await label("Copper Lantern", "Review Unowned", whiskey);
    // One label per other flavor wheel (names avoid "review", which the composer specs search for), and a vodka that has none.
    for (const [name, id] of [["Wheel Scotch", scotch], ["Wheel Agave", tequila], ["Wheel Cognac", cognac], ["Wheel Gin", gin], ["Wheel Vodka", vodka]] as const) {
      await label("Wheel Works", name, id);
    }
    const [bottle] = await sql<{ id: number }[]>`INSERT INTO bottles (expression_id, owner_id, is_open, fill_pct) VALUES (${labels[0]!}, ${admin.id}, true, 60) RETURNING id`;
    // A second bottle of the first label with provenance, so it has two bottles with different variants; one closed bottle of the second label.
    await sql`INSERT INTO bottles (expression_id, owner_id, is_open, fill_pct, is_single_barrel, picked_by, barrel_number) VALUES (${labels[0]!}, ${admin.id}, false, 100, true, ${"Binny's"}, ${"12"})`;
    await sql`INSERT INTO bottles (expression_id, owner_id, is_open, fill_pct) VALUES (${labels[1]!}, ${admin.id}, false, 100)`;

    for (let k = 0; k < 35; k++) {
      const expressionId = labels[k % 3]!;
      const bottleId = expressionId === labels[0] && k % 2 === 0 ? bottle!.id : null;
      const rating = k % 7 === 0 ? null : 5 + ((k * 3) % 10) / 2;
      const tags = k % 5 === 0 ? ["bourbon/sweet/confectionary/caramel"] : [];
      await sql`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, tasted_on, rating, nose, palate, finish, overall, tags)
        VALUES (${admin.id}, ${expressionId}, ${bottleId}, CURRENT_DATE - ${k * 5}::int, ${rating}, ${`Nose ${k}`}, ${`Palate ${k}`}, ${`Finish ${k}`}, ${`Overall ${k}`}, ${tags})`;
    }
  } finally {
    await sql.end();
  }
}

/** Runs one query-callback against the disposable database (for assertions and for changing a row mid-test). */
export async function journalSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const { url, name } = disposableUrl();
  const sql = postgres(url, { max: 1, database: name, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}
