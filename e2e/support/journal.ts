import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { buildTile } from "../../src/lib/cutout-tile";

/** The machine's LOCAL calendar date `daysAgo` days back as YYYY-MM-DD: the browser's "today" is local, the database's CURRENT_DATE is UTC. */
function localDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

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
        VALUES (${admin.id}, ${expressionId}, ${bottleId}, ${localDate(k * 5)}::date, ${rating}, ${`Nose ${k}`}, ${`Palate ${k}`}, ${`Finish ${k}`}, ${`Overall ${k}`}, ${tags})`;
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

export type PaneSeed = {
  /** "Pane Weller": 12 pours, two bottles (standard, Binny's pick) plus elsewhere; the newest is a long-notes pour of the pick; the 6th newest is unrated. */
  weller: { label: number; longNotes: number; unrated: number; standardBottle: number; pickBottle: number; oldest: number; ids: number[] };
  /** "Pane Short": a one-line elsewhere pour (the newest) and an older standard-bottle pour of a bottle. */
  short: { oneLine: number };
  /** "Pane Solo": exactly one tasting. */
  solo: { id: number; bottle: number };
  /** "Pane Gone": a pour whose bottle was deleted (source still owned), and one older elsewhere pour. */
  gone: { id: number; label: number };
};

/**
 * Adds the detail pane's cases to what `seedJournal` made (call it after, so the other specs' counts stay as they are): four labels of the
 * admin. Dates fall between the seeded tastings (two days older than a seeded one), so the Weller label spans pages at size 10.
 */
export async function seedJournalPane(): Promise<PaneSeed> {
  return journalSql(async (sql) => {
    const [admin] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    const [cat] = await sql<{ id: number }[]>`SELECT id FROM categories WHERE field_group = 'whiskey' ORDER BY (slug = 'bourbon') DESC, id LIMIT 1`;
    const [brand] = await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id) VALUES ('Pane Works', 'b-pane-works', ${admin!.id}) RETURNING id`;
    const label = async (name: string) => {
      const [e] = await sql<{ id: number }[]>`INSERT INTO expressions (brand_id, category_id, name, slug, owner_id) VALUES (${brand!.id}, ${cat!.id}, ${name}, ${`e-${name.toLowerCase().replace(/\W+/g, "-")}`}, ${admin!.id}) RETURNING id`;
      return e!.id;
    };
    const standard = async (labelId: number) => (await sql<{ id: number }[]>`INSERT INTO bottles (expression_id, owner_id, is_open, fill_pct) VALUES (${labelId}, ${admin!.id}, true, 50) RETURNING id`)[0]!.id;
    const pick = async (labelId: number) => (await sql<{ id: number }[]>`INSERT INTO bottles (expression_id, owner_id, is_open, fill_pct, is_single_barrel, picked_by, barrel_number) VALUES (${labelId}, ${admin!.id}, true, 80, true, ${"Binny's"}, ${"12"}) RETURNING id`)[0]!.id;
    const pour = async (labelId: number, daysAgo: number, bottleId: number | null, rating: number | null, f: { nose?: string; palate?: string; finish?: string; overall?: string; tags?: string[]; source?: string; place?: string } = {}) =>
      (await sql<{ id: number }[]>`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, source, tasted_at, tasted_on, rating, nose, palate, finish, overall, tags)
        VALUES (${admin!.id}, ${labelId}, ${bottleId}, ${bottleId === null ? (f.source ?? "bar") : "owned"}, ${f.place ?? ""}, ${localDate(daysAgo)}::date, ${rating}, ${f.nose ?? ""}, ${f.palate ?? ""}, ${f.finish ?? ""}, ${f.overall ?? ""}, ${f.tags ?? []}) RETURNING id`)[0]!.id;

    const weller = await label("Pane Weller");
    const std = await standard(weller);
    const pk = await pick(weller);
    const ids: number[] = [];
    const ratings = [7.5, 8.5, 6, 7, 6.5, null, 5.5, 8.5, 7.5, 7, 6, 7];
    for (let i = 0; i < 12; i++) {
      const bottle = i === 0 ? pk : i % 3 === 0 ? pk : i % 3 === 1 ? std : null;
      const long = i === 0;
      ids.push(await pour(weller, i * 5 + 2, bottle, ratings[i]!, long
        ? {
            nose: "Caramel up front, then vanilla bean and a long thread of orange peel that keeps opening as the glass sits for a few minutes.",
            palate: "Cinnamon heat, a thin mid-palate and a little oak that grows louder with every sip, never quite settling into one note.",
            finish: "Short, oaky and a little drying, with a faint sweetness that comes back late and then disappears completely.",
            overall: `A pour I would happily repeat. Better with a drop of water. The second glass opened with orange peel and a little oak, and the finish stayed warm and sweet for a good minute afterwards, which is the part I would want to remember next time. A drop of water brought out more cereal and a faint smoke, and a slow second pour a few days later tasted rounder, sweeter and a good deal less hot than the first. Long pane note ${i}.`,
            tags: ["bourbon/sweet/confectionary/caramel", "bourbon/spice/baking-spice/cinnamon"],
          }
        : { overall: `Pane pour ${i}`, source: "bar", place: "Corner bar" }));
    }

    const short = await label("Pane Short");
    const shortStd = await standard(short);
    await pour(short, 6, shortStd, 7, { overall: "Sweet and easy." });
    const oneLine = await pour(short, 4, null, 6.5, { overall: "A bar pour, watered down.", place: "Corner bar" });

    const solo = await label("Pane Solo");
    const soloBottle = await standard(solo);
    const soloId = await pour(solo, 3, soloBottle, 8, { overall: "Bright and clean." });

    const gone = await label("Pane Gone");
    const goneBottle = await standard(gone);
    const goneId = await pour(gone, 5, goneBottle, 6, { overall: "From a bottle since removed." });
    await pour(gone, 9, null, 5, { overall: "A bar pour.", place: "Corner bar" });
    await sql`DELETE FROM bottles WHERE id = ${goneBottle}`;

    return { weller: { label: weller, longNotes: ids[0]!, unrated: ids[5]!, standardBottle: std, pickBottle: pk, oldest: ids[11]!, ids }, short: { oneLine }, solo: { id: soloId, bottle: soloBottle }, gone: { id: goneId, label: gone } };
  });
}

export type CompareSeed = {
  /** In selection order: Alpha 6.0 (caramel, vanilla), Beta unrated (caramel, cinnamon), Alpha 9.0 (caramel, oak), Beta 7.5 (caramel), Alpha 8.0 (no flavors). Dated 1, 2, 3, 4 and 6 days ago. */
  ids: number[];
  /** A pour of the `member` account (not the admin's), and a deleted pour's id. */
  foreign: number;
  gone: number;
  /** The only pour of a bourbon label "Cmp Solo" (the first-pour card's Compare link). */
  solo: number;
};

/** Adds the compare cases to what `seedJournal` made (call it after): two labels, five pours, flavors shared and unique, one unrated pour, a foreign and a deleted id. */
export async function seedJournalCompare(): Promise<CompareSeed> {
  return journalSql(async (sql) => {
    const [admin] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    const [member] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'member'`;
    const [cat] = await sql<{ id: number }[]>`SELECT id FROM categories WHERE field_group = 'whiskey' ORDER BY (slug = 'bourbon') DESC, id LIMIT 1`;
    // A brand belongs to its owner (the label's foreign key is brand + owner), so each owner gets their own.
    const brands = new Map<number, number>();
    const label = async (name: string, owner: number) => {
      if (!brands.has(owner)) brands.set(owner, (await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id) VALUES ('Cmp Works', ${`b-cmp-works-${owner}`}, ${owner}) RETURNING id`)[0]!.id);
      return (await sql<{ id: number }[]>`INSERT INTO expressions (brand_id, category_id, name, slug, owner_id) VALUES (${brands.get(owner)!}, ${cat!.id}, ${name}, ${`e-${name.toLowerCase().replace(/\W+/g, "-")}`}, ${owner}) RETURNING id`)[0]!.id;
    };
    const pour = async (owner: number, labelId: number, daysAgo: number, rating: number | null, tags: string[], text: string) =>
      (await sql<{ id: number }[]>`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, source, tasted_at, tasted_on, rating, nose, palate, finish, overall, tags)
        VALUES (${owner}, ${labelId}, ${null}, 'bar', 'Corner bar', ${localDate(daysAgo)}::date, ${rating}, ${`${text} nose`}, ${`${text} palate`}, ${`${text} finish`}, ${`${text} overall`}, ${tags}) RETURNING id`)[0]!.id;
    const caramel = "bourbon/sweet/confectionary/caramel";
    const vanilla = "bourbon/sweet/confectionary/vanilla";
    const cinnamon = "bourbon/spice/baking-spice/cinnamon";
    const oak = "bourbon/woody/oak/oak";

    const alpha = await label("Cmp Alpha", admin!.id);
    const beta = await label("Cmp Beta", admin!.id);
    const ids = [
      await pour(admin!.id, alpha, 1, 6, [caramel, vanilla], "First"),
      await pour(admin!.id, beta, 2, null, [caramel, cinnamon], "Second"),
      await pour(admin!.id, alpha, 3, 9, [caramel, oak], "Third"),
      await pour(admin!.id, beta, 4, 7.5, [caramel], "Fourth"),
      await pour(admin!.id, alpha, 6, 8, [], "Fifth"),
    ];
    const memberLabel = await label("Cmp Member Label", member!.id);
    const foreign = await pour(member!.id, memberLabel, 1, 5, [], "Foreign");
    const gone = await pour(admin!.id, alpha, 7, 5, [], "Gone");
    await sql`DELETE FROM tasting_notes WHERE id = ${gone}`;
    const solo = await pour(admin!.id, await label("Cmp Solo", admin!.id), 9, 7, [], "Solo");
    return { ids, foreign, gone, solo };
  });
}

export type PolishSeed = {
  /** "High West Campfire": one open bottle with its own cutout photo (and baked tile); one pour with 28 flavors. */
  highWest: { label: number; bottle: number; pour: number; flavors: number };
  /** "Willett Family Estate Single Barrel Bourbon": a long name; the label (not the bottle) has a non-cutout photo; one pour. */
  willett: { label: number; bottle: number; pour: number };
  /** "Weller Weller 12" stored as brand Weller, name Weller 12: shown as "Weller 12". */
  weller: { label: number; pour: number };
};

/** A tall bottle silhouette (300x560), transparent when `cutout`, else flattened on white like a studio photo. */
async function bottlePicture(cutout: boolean): Promise<{ png: Buffer; webp: Buffer }> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="560" viewBox="0 0 300 560">
    <path d="M120 10h60v70c0 25 30 40 38 75 8 30 8 60 8 95v265a20 20 0 0 1-20 20H86a20 20 0 0 1-20-20V250c0-35 0-65 8-95 8-35 46-50 46-75z" fill="#6b3b17"/>
    <rect x="86" y="300" width="128" height="140" rx="4" fill="#f3ead8"/><rect x="120" y="0" width="60" height="30" fill="#2b1a0c"/></svg>`;
  const base = sharp(Buffer.from(svg));
  const picture = cutout ? base.ensureAlpha() : base.flatten({ background: "#ffffff" });
  const png = await picture.clone().png().toBuffer();
  const webp = await picture.clone().resize({ height: 400, fit: "inside" }).webp({ quality: 85 }).toBuffer();
  return { png, webp };
}

/** Writes one test photo into the uploads volume (`bottles/<id>.png`, `bottles/thumbs/<id>.webp` and, for a cutout, `bottles/tiles/<id>.webp`) and returns its paths. */
async function writePhoto(cutout: boolean): Promise<{ filePath: string; thumbPath: string }> {
  const root = process.env.UPLOAD_DIR;
  if (!root || !path.resolve(root).startsWith("/tmp/")) throw new Error("writePhoto: UPLOAD_DIR must be a throwaway directory under /tmp");
  const id = randomUUID();
  const { png, webp } = await bottlePicture(cutout);
  for (const dir of ["bottles", "bottles/thumbs", "bottles/tiles"]) await mkdir(path.join(root, dir), { recursive: true });
  await writeFile(path.join(root, `bottles/${id}.png`), png);
  await writeFile(path.join(root, `bottles/thumbs/${id}.webp`), webp);
  if (cutout) {
    const tile = await buildTile(png);
    if (!tile) throw new Error("writePhoto: the silhouette was not read as a cutout");
    await writeFile(path.join(root, `bottles/tiles/${id}.webp`), tile);
  }
  return { filePath: `bottles/${id}.png`, thumbPath: `bottles/thumbs/${id}.webp` };
}

const FLAVOR_WORDS = [
  "caramel", "vanilla", "honey", "toffee", "maple", "butterscotch", "cinnamon", "clove", "nutmeg", "oak", "leather", "tobacco", "cherry", "orange",
  "marzipan", "molasses", "brown-sugar", "baking-spice", "dried-fruit", "walnut", "pecan", "cocoa", "coffee", "mint", "pepper", "ginger", "raisin", "apricot",
];

/** Adds the Journal polish cases (names, photos, many flavors) to what `seedJournal` made; call it after. Writes photo files under UPLOAD_DIR. */
export async function seedJournalPolish(): Promise<PolishSeed> {
  const cutout = await writePhoto(true);
  const plain = await writePhoto(false);
  return journalSql(async (sql) => {
    const [admin] = await sql<{ id: number }[]>`SELECT id FROM users WHERE username = 'admin'`;
    const [cat] = await sql<{ id: number }[]>`SELECT id FROM categories WHERE field_group = 'whiskey' ORDER BY (slug = 'bourbon') DESC, id LIMIT 1`;
    const label = async (brand: string, name: string, photo?: { filePath: string; thumbPath: string }) => {
      const [b] = await sql<{ id: number }[]>`INSERT INTO brands (name, slug, owner_id) VALUES (${brand}, ${`b-polish-${brand.toLowerCase().replace(/\W+/g, "-")}`}, ${admin!.id}) RETURNING id`;
      const [e] = await sql<{ id: number }[]>`INSERT INTO expressions (brand_id, category_id, name, slug, owner_id, photo_path, photo_thumb_path, photo_is_cutout)
        VALUES (${b!.id}, ${cat!.id}, ${name}, ${`e-polish-${name.toLowerCase().replace(/\W+/g, "-")}`}, ${admin!.id}, ${photo?.filePath ?? null}, ${photo?.thumbPath ?? null}, ${photo ? false : null}) RETURNING id`;
      return e!.id;
    };
    const bottle = async (labelId: number) => (await sql<{ id: number }[]>`INSERT INTO bottles (expression_id, owner_id, is_open, fill_pct) VALUES (${labelId}, ${admin!.id}, true, 70) RETURNING id`)[0]!.id;
    const pour = async (labelId: number, bottleId: number, daysAgo: number, rating: number, tags: string[]) =>
      (await sql<{ id: number }[]>`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, source, tasted_at, tasted_on, rating, nose, palate, finish, overall, tags)
        VALUES (${admin!.id}, ${labelId}, ${bottleId}, 'owned', '', ${localDate(daysAgo)}::date, ${rating}, '', '', '', 'Polish pour', ${tags}) RETURNING id`)[0]!.id;

    const campfire = await label("High West", "Campfire");
    const campfireBottle = await bottle(campfire);
    await sql`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary, is_cutout) VALUES (${campfireBottle}, ${cutout.filePath}, ${cutout.thumbPath}, true, true)`;
    const tags = FLAVOR_WORDS.map((word) => `bourbon/sweet/confectionary/${word}`);
    const campfirePour = await pour(campfire, campfireBottle, 1, 8, tags);

    const willett = await label("Willett", "Family Estate Single Barrel Bourbon", plain);
    const willettBottle = await bottle(willett);
    const willettPour = await pour(willett, willettBottle, 2, 9, ["bourbon/sweet/confectionary/caramel"]);

    const weller = await label("Weller", "Weller 12");
    const wellerPour = await pour(weller, await bottle(weller), 3, 7, []);
    return { highWest: { label: campfire, bottle: campfireBottle, pour: campfirePour, flavors: tags.length }, willett: { label: willett, bottle: willettBottle, pour: willettPour }, weller: { label: weller, pour: wellerPour } };
  });
}

/** The writing area's heading in new-pour mode changes with the viewer's time of day; either apostrophe. */
export const POUR_TITLE = /^(This morning|Today|This evening|Tonight)['’]s pour$/;

/** The writing area's panel, whichever mode it is in: a pour by the time of day, or "Editing {name}". The one place the specs name it. */
export const composerPanel = (page: Page) => page.getByRole("region", { name: /^((This morning|Today|This evening|Tonight)['’]s pour|Editing .*)$/ });
