import postgres from "postgres";

/** One label each, with the mashbill style(s) it carries: family, style (null for none). A label with two entries is a blend. */
export const STYLE_LABELS: Array<{ name: string; category: string; mashbills: Array<[family: string, style: string | null]> }> = [
  { name: "Sty Wheat Trad", category: "bourbon", mashbills: [["wheated-bourbon", "traditional-wheat"]] },
  { name: "Sty Wheat Med", category: "bourbon", mashbills: [["wheated-bourbon", "medium-wheat"]] },
  // The built-in Generic "Wheated" has the family and no style, so this family offers a No style row.
  { name: "Sty Wheat Plain", category: "bourbon", mashbills: [["wheated-bourbon", null]] },
  { name: "Sty Rye High", category: "rye", mashbills: [["rye-whiskey", "high-rye-whiskey"]] },
  { name: "Sty Rye Barely", category: "rye", mashbills: [["rye-whiskey", "barely-legal-rye"]] },
  { name: "Sty Ryebourbon", category: "bourbon", mashbills: [["rye-recipe-bourbon", "traditional-rye"]] },
  { name: "Sty Four", category: "bourbon", mashbills: [["four-grain-bourbon", null]] },
  { name: "Sty Unknown", category: "bourbon", mashbills: [["unknown", null]] },
  // A blend: it shows under both families, once each.
  { name: "Sty Blend", category: "bourbon", mashbills: [["wheated-bourbon", "traditional-wheat"], ["rye-whiskey", "high-rye-whiskey"]] },
];

const BRAND_SLUG = "e2e-style-brand";

function connect() {
  const url = process.env.DATABASE_URL;
  if (!url || !/\/rickhouse_[a-z0-9_]*(test|tourney|scratch|proto)[a-z0-9_]*$/.test(url)) throw new Error("the style seed needs a scratch database");
  return postgres(url, { max: 1, onnotice: () => {} });
}

/** Adds STYLE_LABELS, each with a bottle, to one account. Call removeStyleLabels when the spec is done with them. */
export async function seedStyleLabels(username: string): Promise<void> {
  const sql = connect();
  try {
    const [owner] = await sql`select id from users where username = ${username}`;
    const [brand] = await sql`insert into brands (owner_id, name, slug) values (${owner!.id}, 'Stylewood', ${BRAND_SLUG}) returning id`;
    for (const [n, label] of STYLE_LABELS.entries()) {
      const [category] = await sql`select id from categories where slug = ${label.category}`;
      const [expression] = await sql`
        insert into expressions (owner_id, brand_id, category_id, name, slug, proof)
        values (${owner!.id}, ${brand!.id}, ${category!.id}, ${label.name}, ${`e2e-style-${n}`}, 90) returning id`;
      for (const [position, [family, style]] of label.mashbills.entries()) {
        // Chosen by hand, so the grains do not recalculate the style.
        const [mashbill] = await sql`insert into mashbills (owner_id, style_family, style_level, style_picked) values (${owner!.id}, ${family}, ${style}, true) returning id`;
        await sql`insert into expression_mashbills (expression_id, mashbill_id, position) values (${expression!.id}, ${mashbill!.id}, ${position})`;
      }
      await sql`insert into bottles (owner_id, expression_id) values (${owner!.id}, ${expression!.id})`;
    }
  } finally {
    await sql.end();
  }
}

export async function removeStyleLabels(): Promise<void> {
  const sql = connect();
  try {
    const labels = sql`select e.id from expressions e join brands b on b.id = e.brand_id where b.slug = ${BRAND_SLUG}`;
    await sql`delete from bottles where expression_id in (${labels})`;
    await sql`delete from mashbills where id in (select em.mashbill_id from expression_mashbills em where em.expression_id in (${labels}))`;
    await sql`delete from expressions where brand_id in (select id from brands where slug = ${BRAND_SLUG})`;
    await sql`delete from brands where slug = ${BRAND_SLUG}`;
  } finally {
    await sql.end();
  }
}

const BULK_SLUGS = ["e2e-bulk-q", "e2e-bulk-r"];

/**
 * Enough Four Grain Bourbon labels (one bottle each, two brands, 30 apiece) that the filter has more than one page at 25 a page.
 * Cheap on purpose: one statement per table. Call removeBulkStyleLabels when done.
 */
export async function seedBulkStyleLabels(username: string): Promise<void> {
  const sql = connect();
  try {
    const [owner] = await sql`select id from users where username = ${username}`;
    const [category] = await sql`select id from categories where slug = 'bourbon'`;
    const [mashbill] = await sql`insert into mashbills (owner_id, style_family, style_level, style_picked) values (${owner!.id}, 'four-grain-bourbon', null, true) returning id`;
    for (const [n, slug] of BULK_SLUGS.entries()) {
      const name = n === 0 ? "Qa Bulk Brand" : "Rb Bulk Brand";
      const [brand] = await sql`insert into brands (owner_id, name, slug) values (${owner!.id}, ${name}, ${slug}) returning id`;
      const made = await sql`
        insert into expressions (owner_id, brand_id, category_id, name, slug, proof)
        select ${owner!.id}, ${brand!.id}, ${category!.id}, ${`Bulk ${n === 0 ? "Q" : "R"} `} || lpad(g::text, 2, '0'), ${`e2e-bulk-${n}-`} || g, 90 from generate_series(1, 30) g
        returning id`;
      await sql`insert into expression_mashbills (expression_id, mashbill_id, position) select id, ${mashbill!.id}, 0 from expressions where brand_id = ${brand!.id}`;
      await sql`insert into bottles (owner_id, expression_id) select ${owner!.id}, id from expressions where brand_id = ${brand!.id}`;
      if (made.length !== 30) throw new Error("bulk seed did not add 30 labels");
    }
  } finally {
    await sql.end();
  }
}

export async function removeBulkStyleLabels(): Promise<void> {
  const sql = connect();
  try {
    const brands = sql`select id from brands where slug in ${sql(BULK_SLUGS)}`;
    await sql`delete from bottles where expression_id in (select id from expressions where brand_id in (${brands}))`;
    await sql`delete from mashbills where id in (select em.mashbill_id from expression_mashbills em join expressions e on e.id = em.expression_id where e.brand_id in (${brands}))`;
    await sql`delete from expressions where brand_id in (${brands})`;
    await sql`delete from brands where slug in ${sql(BULK_SLUGS)}`;
  } finally {
    await sql.end();
  }
}
