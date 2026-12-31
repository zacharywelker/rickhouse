/**
 * Drizzle mirror of `schema.sql`, which remains the source of truth for the
 * data model. Keep the two in lockstep: if you change one, change the other.
 *
 * Three rules from SPEC.md are load-bearing here:
 *   1. `expressions` (the product) and `bottles` (the physical unit) stay split.
 *   2. Distilleries, mashbills and finishes are many-to-many with `position`.
 *   3. Category-specific fields are sparse nullable columns, not EAV or JSONB.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  doublePrecision,
  numeric,
  pgTable,
  pgView,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/** Case-insensitive text. Requires `CREATE EXTENSION citext`. */
const citext = customType<{ data: string; driverData: string }>({
  dataType() {
    return "citext";
  },
});

/** Money: numeric in Postgres, string in TS. Never parse these into floats. */
const money = (name: string) => numeric(name, { precision: 10, scale: 2 });
/** Percentage-ish numerics (proof, share, grain split). Also string in TS. */
const pct = (name: string) => numeric(name, { precision: 5, scale: 2 });

// ------------------------------------------------------------
// Taxonomy
// ------------------------------------------------------------

/**
 * Self-referencing: Whiskey > American Whiskey > Bourbon, and later
 * Rum > Jamaican > Pot Still, in one structure.
 */
export const categories = pgTable(
  "categories",
  {
    id: serial("id").primaryKey(),
    name: citext("name").notNull(),
    slug: text("slug").notNull().unique(),
    parentId: integer("parent_id").references((): AnyPgColumn => categories.id, { onDelete: "set null" }),
    /** Drives the conditional field sections in the expression form. */
    fieldGroup: text("field_group").notNull().default("other").$type<FieldGroup>(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("categories_parent_idx").on(t.parentId), unique().on(t.name, t.parentId)],
);

/** Ownership chains: Brown-Forman -> Old Forester. */
export const companies = pgTable(
  "companies",
  {
    id: serial("id").primaryKey(),
    /** The account this belongs to. Everything but categories is per-user. */
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    name: citext("name").notNull(),
    slug: text("slug").notNull(),
    parentId: integer("parent_id").references((): AnyPgColumn => companies.id, { onDelete: "set null" }),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    website: text("website"),
    /** Where it is, from a lookup of its place or a pasted link; the server manages these (a place change clears them). */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    notes: text("notes"),
  },
  (t) => [
    check("companies_latitude_check", sql`${t.latitude} IS NULL OR ${t.latitude} BETWEEN -90 AND 90`),
    check("companies_longitude_check", sql`${t.longitude} IS NULL OR ${t.longitude} BETWEEN -180 AND 180`),
    check("companies_coordinates_pair_check", sql`(${t.latitude} IS NULL) = (${t.longitude} IS NULL)`),
    index("companies_parent_idx").on(t.parentId),
    index("companies_owner_idx").on(t.ownerId),
    unique("companies_owner_name_unique").on(t.ownerId, t.name),
    unique("companies_owner_slug_unique").on(t.ownerId, t.slug),
  ],
);

export const brands = pgTable(
  "brands",
  {
    id: serial("id").primaryKey(),
    /** The account this belongs to. Everything but categories is per-user. */
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    name: citext("name").notNull(),
    slug: text("slug").notNull(),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    /** Non-distiller producer: sources whiskey rather than distilling it. */
    isNdp: boolean("is_ndp").notNull().default(false),
    notes: text("notes"),
  },
  (t) => [
    index("brands_company_idx").on(t.companyId),
    index("brands_owner_idx").on(t.ownerId),
    unique("brands_owner_name_unique").on(t.ownerId, t.name),
    unique("brands_owner_slug_unique").on(t.ownerId, t.slug),
  ],
);

/**
 * What a distillery row stands for:
 *   named       a real distillery
 *   undisclosed a placeholder for a place a label admits to and nothing more
 *
 * Whether a label's link to a real distillery is a guess is not recorded here:
 * that is per label (`expression_distilleries.is_inferred`), because the same
 * distillery is stated on one bottle and only inferred on another.
 */
export const DISTILLERY_DISCLOSURES = ["named", "undisclosed"] as const;
export type DistilleryDisclosure = (typeof DISTILLERY_DISCLOSURES)[number];

export const distilleries = pgTable(
  "distilleries",
  {
    id: serial("id").primaryKey(),
    /** The account this belongs to. Everything but categories is per-user. */
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    name: citext("name").notNull(),
    slug: text("slug").notNull(),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    /** Scotch region (Speyside, Islay…), copied onto a label's regions when the distillery is linked. */
    region: text("region"),
    dspNumber: text("dsp_number"),
    nomNumber: text("nom_number"),
    founded: integer("founded"),
    isDefunct: boolean("is_defunct").notNull().default(false),
    /** How much the label told us; see DISTILLERY_DISCLOSURES. */
    disclosure: text("disclosure", { enum: DISTILLERY_DISCLOSURES }).notNull().default("named"),
    /** Where it is, from a lookup of its place or a pasted link; the server manages these (a place change clears them). */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    notes: text("notes"),
  },
  (t) => [
    check("distilleries_latitude_check", sql`${t.latitude} IS NULL OR ${t.latitude} BETWEEN -90 AND 90`),
    check("distilleries_longitude_check", sql`${t.longitude} IS NULL OR ${t.longitude} BETWEEN -180 AND 180`),
    check("distilleries_coordinates_pair_check", sql`(${t.latitude} IS NULL) = (${t.longitude} IS NULL)`),
    index("distilleries_company_idx").on(t.companyId),
    index("distilleries_owner_idx").on(t.ownerId),
    unique("distilleries_owner_name_unique").on(t.ownerId, t.name),
    unique("distilleries_owner_slug_unique").on(t.ownerId, t.slug),
  ],
);

/**
 * Reusable so you can ask "everything using this recipe" — and reused across
 * distilleries on purpose, because the same recipe name gets used by more
 * than one producer. Which distillery supplied it is a property of a given
 * label's blend, not of the recipe, so that link lives on
 * `expressionMashbills` instead.
 */
export const mashbills = pgTable("mashbills", {
  id: serial("id").primaryKey(),
  /** The account this belongs to. Everything but categories is per-user. */
  ownerId: integer("owner_id")
    .notNull()
    .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  /**
   * The reference name of a secret mashbill ("Buffalo Trace Wheated") or the
   * name of a generic one ("High Rye"); unused otherwise — a mashbill shows
   * as its recipe.
   */
  name: citext("name"),
  /** Family key from src/lib/mashbill-styles/catalog.ts. Null is not calculated yet; "unknown" is calculated and unknown. Recalculated from the grains on every start unless style_picked. */
  styleFamily: text("style_family"),
  /** Style key within the family, or null when the family has no styles. */
  styleLevel: text("style_level"),
  /** A person chose the family and style, so the grains do not recalculate them. */
  stylePicked: boolean("style_picked").notNull().default(false),
  /** The distillery keeps the recipe secret; any recipe here is an estimate and `name` is what shows. */
  isSecret: boolean("is_secret").notNull().default(false),
  /**
   * A style rather than a recipe ("High Rye", "Wheated"), for a label that
   * says no more than that. Has no grains; `name` is what shows. Every
   * account starts with a few (drizzle/0024).
   */
  isGeneric: boolean("is_generic").notNull().default(false),
  /** Disclosed shares do not account for every grain; the remainder is unknown. */
  isPartial: boolean("is_partial").notNull().default(false),
  notes: text("notes"),
}, (t) => [
  index("mashbills_owner_idx").on(t.ownerId),
  check("mashbills_secret_or_generic_check", sql`NOT (${t.isSecret} AND ${t.isGeneric})`),
  // A secret or generic mashbill is known by its name, so the name is unique
  // among those (drizzle/0025). Recipes are compared by the app on save.
  uniqueIndex("mashbills_owner_name_unique").on(t.ownerId, t.name).where(sql`${t.isSecret} OR ${t.isGeneric}`),
]);

/**
 * Grains as rows (M7). The old fixed columns handled exactly one unusual
 * grain; a recipe with both oats and triticale lost the second one's name.
 *
 * The 99–101 tolerance lives in a DEFERRABLE constraint trigger in Postgres,
 * which Drizzle has no way to declare — see schema.sql. It fires at commit, so
 * a multi-row edit can pass through totals that are not 100.
 */
export const mashbillGrains = pgTable(
  "mashbill_grains",
  {
    id: serial("id").primaryKey(),
    mashbillId: integer("mashbill_id")
      .notNull()
      .references(() => mashbills.id, { onDelete: "cascade" }),
    grain: text("grain").notNull(),
    percent: pct("percent").notNull(),
    /** Entry order. Display sorts by percent; this is only the tiebreak. */
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("mashbill_grains_mashbill_idx").on(t.mashbillId),
    unique().on(t.mashbillId, t.grain),
    check("mashbill_grains_percent_check", sql`${t.percent} > 0 AND ${t.percent} <= 100`),
  ],
);


export const finishes = pgTable("finishes", {
  id: serial("id").primaryKey(),
  /** The account this belongs to. Everything but categories is per-user. */
  ownerId: integer("owner_id")
    .notNull()
    .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  name: citext("name").notNull(),
  slug: text("slug").notNull(),
  finishType: text("finish_type").notNull().default("other").$type<FinishType>(),
  notes: text("notes"),
}, (t) => [
  index("finishes_owner_idx").on(t.ownerId),
  unique("finishes_owner_name_unique").on(t.ownerId, t.name),
  unique("finishes_owner_slug_unique").on(t.ownerId, t.slug),
]);

export const cooperages = pgTable("cooperages", {
  id: serial("id").primaryKey(),
  ownerId: integer("owner_id")
    .notNull()
    .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  name: citext("name").notNull(),
  slug: text("slug").notNull(),
  city: text("city"),
  state: text("state"),
  country: text("country"),
  /** Where it is, from a lookup of its place or a pasted link; the server manages these (a place change clears them). */
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  notes: text("notes"),
}, (t) => [
  check("cooperages_latitude_check", sql`${t.latitude} IS NULL OR ${t.latitude} BETWEEN -90 AND 90`),
  check("cooperages_longitude_check", sql`${t.longitude} IS NULL OR ${t.longitude} BETWEEN -180 AND 180`),
  check("cooperages_coordinates_pair_check", sql`(${t.latitude} IS NULL) = (${t.longitude} IS NULL)`),
  index("cooperages_owner_idx").on(t.ownerId),
  unique("cooperages_owner_name_unique").on(t.ownerId, t.name),
  unique("cooperages_owner_slug_unique").on(t.ownerId, t.slug),
]);

/** Reusable source ingredients. The label links to as many as its recipe names. */
export const INGREDIENT_KINDS = ["maguey", "distillate", "rum_base", "botanical", "gin_base", "vodka_base", "flavor", "liqueur_base"] as const;
export type IngredientKind = (typeof INGREDIENT_KINDS)[number];
export const ingredients = pgTable("ingredients", {
  id: serial("id").primaryKey(),
  ownerId: integer("owner_id").notNull().references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: INGREDIENT_KINDS }).notNull(),
  name: citext("name").notNull(),
  family: text("family"),
}, (t) => [
  index("ingredients_owner_idx").on(t.ownerId),
  unique("ingredients_owner_kind_name_unique").on(t.ownerId, t.kind, t.name),
  check("ingredients_family_check", sql`${t.family} IS NULL OR ${t.family} IN ('grape', 'apple', 'pear', 'other')`),
]);

export const stores = pgTable(
  "stores",
  {
    id: serial("id").primaryKey(),
    /** The account this belongs to. Everything but categories is per-user. */
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    name: citext("name").notNull(),
    slug: text("slug").notNull(),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    isOnline: boolean("is_online").notNull().default(false),
    url: text("url"),
    /** Where it is, from a lookup of its place or a pasted link; the server manages these (a place change clears them). */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    notes: text("notes"),
  },
  (t) => [
    check("stores_latitude_check", sql`${t.latitude} IS NULL OR ${t.latitude} BETWEEN -90 AND 90`),
    check("stores_longitude_check", sql`${t.longitude} IS NULL OR ${t.longitude} BETWEEN -180 AND 180`),
    check("stores_coordinates_pair_check", sql`(${t.latitude} IS NULL) = (${t.longitude} IS NULL)`),
    index("stores_owner_idx").on(t.ownerId),
    unique("stores_owner_name_place_unique").on(t.ownerId, t.name, t.city, t.state, t.country),
    unique("stores_owner_slug_unique").on(t.ownerId, t.slug),
  ],
);

// ------------------------------------------------------------
// Expressions (the product)
// ------------------------------------------------------------

export const expressions = pgTable(
  "expressions",
  {
    id: serial("id").primaryKey(),
    /** The account this belongs to. Everything but categories is per-user. */
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    brandId: integer("brand_id")
      .notNull()
      .references(() => brands.id, { onDelete: "restrict" }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    name: citext("name").notNull(),
    slug: text("slug").notNull(),

    // Strength, as the product is normally sold. A bottle may override it.
    proof: pct("proof"),
    abv: pct("abv").generatedAlwaysAs(sql`(proof / 2.0)`),
    isCaskStrength: boolean("is_cask_strength").notNull().default(false),
    /** Every bottle of this label is a single barrel (Russell's Reserve Single Barrel); a bottle still has its own tick. */
    alwaysSingleBarrel: boolean("always_single_barrel").notNull().default(false),
    isBottledInBond: boolean("is_bottled_in_bond").notNull().default(false),
    /** An unaged tequila bottled undiluted from the still. Navy Strength and Overproof are worked out from the proof. */
    isStillProof: boolean("is_still_proof").notNull().default(false),

    // Age, as the product is normally sold. A bottle may override it.
    // NULL age_years = NAS; age_statement carries the human text.
    ageYears: numeric("age_years", { precision: 4, scale: 1 }),
    ageYearsSource: text("age_years_source").notNull().default("entered").$type<"entered" | "derived">(),
    ageMonths: integer("age_months"),
    ageDays: integer("age_days"),
    ageStatement: text("age_statement"),
    /** When the product is normally barrel-filled (distilled) and bottled; a bottle inherits them unless it has its own. */
    barrelFilledOn: date("barrel_filled_on"),
    bottledOn: date("bottled_on"),
    // Designations that imply a minimum age (SPEC #12): checking one fills in
    // age_statement when it is blank, without overwriting a more specific
    // statement someone already typed — Old Grand Dad 7 is bottled-in-bond
    // (>= 4 years) but the label says "7 Year", and 7 Year is what should show.
    isStraight: boolean("is_straight").notNull().default(false),
    isNas: boolean("is_nas").notNull().default(false),
    /** A tequila class or a legally defined brandy age designation; numbers remain known ages only. */
    tequilaClass: text("tequila_class"),
    brandyGrade: text("brandy_grade"),
    /** Calvados: aoc-calvados, pays-d-auge or domfrontais. */
    calvadosAppellation: text("calvados_appellation"),
    /** The year of a Millésime (Armagnac, Calvados). */
    brandyVintageYear: integer("brandy_vintage_year"),
    /** A Peruvian pisco from partly fermented must. */
    isMostoVerde: boolean("is_mosto_verde").notNull().default(false),
    ginStyle: text("gin_style"),
    isAgedGin: boolean("is_aged_gin").notNull().default(false),
    /** Used by Amaro, Liqueur and Rum; a label in those groups shows no age or casks until it is on. */
    isAged: boolean("is_aged").notNull().default(false),
    amaroStyle: text("amaro_style"),
    /** Scotch: unknown, unpeated, or peated. Irish uses unknown or peated. */
    peatStatus: text("peat_status").notNull().default("unknown"),
    originCountry: text("origin_country"),
    originRegion: text("origin_region"),
    originCountryManual: boolean("origin_country_manual").notNull().default(false),
    originRegionManual: boolean("origin_region_manual").notNull().default(false),
    dairyStatus: text("dairy_status").notNull().default("unknown"),
    isNonChillFiltered: boolean("is_non_chill_filtered").notNull().default(false),

    // Process
    isChillFiltered: boolean("is_chill_filtered"),
    colorAdded: boolean("color_added"),
    entryProof: pct("entry_proof"),
    charLevel: text("char_level"),
    /** Barrel maker, relevant to whisky maturation. */
    cooperageId: integer("cooperage_id").references(() => cooperages.id, { onDelete: "set null" }),

    msrp: money("msrp"),
    sizeMl: integer("size_ml").notNull().default(750),
    upc: text("upc"),
    /** Scotch regions the whisky comes from (SCOTCH_REGIONS); several for a blend. Null: none given. */
    regions: text("regions").array(),
    description: text("description"),
    /** The label's own photo, relative to the uploads volume. */
    photoPath: text("photo_path"),
    photoThumbPath: text("photo_thumb_path"),
    /** Whether the photo is a cutout. Null: no photo, or not yet known. */
    photoIsCutout: boolean("photo_is_cutout"),

    // ---- Rum-specific (shown when category.field_group = 'rum')
    stillType: text("still_type"),
    estate: text("estate"),
    marque: text("marque"),
    esterGl: numeric("ester_gl", { precision: 8, scale: 2 }),
    sugarGPerL: numeric("sugar_g_per_l", { precision: 6, scale: 2 }),
    isSolera: boolean("is_solera"),
    /** The old free-text range (calendar years); dormant, replaced by the two ages below. */
    soleraRange: text("solera_range"),
    soleraLowYears: numeric("solera_low_years", { precision: 4, scale: 1 }),
    soleraHighYears: numeric("solera_high_years", { precision: 4, scale: 1 }),
    tropicalYears: numeric("tropical_years", { precision: 4, scale: 1 }),
    continentalYears: numeric("continental_years", { precision: 4, scale: 1 }),
    molassesOrCane: text("molasses_or_cane"),

    // ---- Agave-specific
    agaveType: text("agave_type"),
    agaveRegion: text("agave_region"),
    /** Mezcal only: mezcal, artesanal or ancestral. */
    mezcalProduction: text("mezcal_production"),
    /** Mezcal only: abocado-con or destilado-con (the flavors are ingredient links). */
    mezcalFlavorMethod: text("mezcal_flavor_method"),
    cookingMethod: text("cooking_method"),
    extraction: text("extraction"),
    isAdditiveFree: boolean("is_additive_free"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("expressions_brand_idx").on(t.brandId),
    index("expressions_category_idx").on(t.categoryId),
    // Barcode lookup. Not unique: relabels and regional variants share codes.
    index("expressions_upc_idx").on(t.upc).where(sql`${t.upc} IS NOT NULL`),
    unique().on(t.brandId, t.name),
    index("expressions_owner_idx").on(t.ownerId),
    unique("expressions_owner_slug_unique").on(t.ownerId, t.slug),
  ],
);

export const expressionDistilleries = pgTable(
  "expression_distilleries",
  {
    expressionId: integer("expression_id")
      .notNull()
      .references(() => expressions.id, { onDelete: "cascade" }),
    distilleryId: integer("distillery_id")
      .notNull()
      .references(() => distilleries.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    sharePct: pct("share_pct"),
    /** Identified from outside the label, so never presented as fact. */
    isInferred: boolean("is_inferred").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.expressionId, t.distilleryId] })],
);

export const expressionIngredients = pgTable("expression_ingredients", {
  expressionId: integer("expression_id").notNull().references(() => expressions.id, { onDelete: "cascade" }),
  ingredientId: integer("ingredient_id").notNull().references(() => ingredients.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  /** An Amaro botanical may be present because of its style and independently entered by the owner. */
  isManual: boolean("is_manual").notNull().default(true),
  /** This ingredient's share of the blend (a grape of a Cognac, a fruit of a Calvados); null when not stated. */
  sharePct: pct("share_pct"),
}, (t) => [primaryKey({ columns: [t.expressionId, t.ingredientId] })]);

/**
 * A label's photos (phase 5B). One of them is the hero. `expressions.photo_path/photo_thumb_path/photo_is_cutout` stay as a
 * pointer to the hero's file, rewritten only by src/lib/expressions/label-photos.ts, until the phone app reads the gallery.
 */
export const expressionPhotos = pgTable(
  "expression_photos",
  {
    id: serial("id").primaryKey(),
    expressionId: integer("expression_id")
      .notNull()
      .references(() => expressions.id, { onDelete: "cascade" }),
    /** Relative to the uploads volume. */
    filePath: text("file_path").notNull(),
    thumbPath: text("thumb_path"),
    /** Whether the photo is a cutout. Null: not yet known. */
    isCutout: boolean("is_cutout"),
    caption: text("caption"),
    isHero: boolean("is_hero").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("expression_photos_expression_idx").on(t.expressionId),
    uniqueIndex("expression_photos_one_hero").on(t.expressionId).where(sql`${t.isHero}`),
  ],
);

/**
 * Older names a label has gone by. A bottle may say which version it is
 * (`bottles.expression_name_id`); the years are optional and display only.
 */
export const expressionNames = pgTable(
  "expression_names",
  {
    id: serial("id").primaryKey(),
    expressionId: integer("expression_id")
      .notNull()
      .references(() => expressions.id, { onDelete: "cascade" }),
    name: citext("name").notNull(),
    yearFrom: integer("year_from"),
    yearTo: integer("year_to"),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("expression_names_expression_idx").on(t.expressionId),
    unique("expression_names_expression_name_unique").on(t.expressionId, t.name),
    check("expression_names_years_check", sql`${t.yearFrom} IS NULL OR ${t.yearTo} IS NULL OR ${t.yearFrom} <= ${t.yearTo}`),
  ],
);

/**
 * Vintages of a label — Booker's quarterly batches, a yearly vertical.
 * Each may carry its own proof, age and MSRP; blank inherits from the label.
 * A bottle may point at one (`bottles.release_id`), and its own overrides
 * still win over the release's.
 */
export const expressionReleases = pgTable(
  "expression_releases",
  {
    id: serial("id").primaryKey(),
    expressionId: integer("expression_id")
      .notNull()
      .references(() => expressions.id, { onDelete: "cascade" }),
    name: citext("name").notNull(),
    releaseYear: integer("release_year"),
    proof: pct("proof"),
    abv: pct("abv").generatedAlwaysAs(sql`(proof / 2.0)`),
    ageYears: numeric("age_years", { precision: 4, scale: 1 }),
    ageYearsSource: text("age_years_source").notNull().default("entered").$type<"entered" | "derived">(),
    ageMonths: integer("age_months"),
    ageDays: integer("age_days"),
    ageStatement: text("age_statement"),
    msrp: money("msrp"),
    /** The release's own label photo, relative to the uploads volume. */
    photoPath: text("photo_path"),
    photoThumbPath: text("photo_thumb_path"),
    /** Whether the photo is a cutout. Null: no photo, or not yet known. */
    photoIsCutout: boolean("photo_is_cutout"),
    notes: text("notes"),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("expression_releases_expression_idx").on(t.expressionId),
    unique("expression_releases_expression_name_unique").on(t.expressionId, t.name),
  ],
);

/** The same for distilleries. */
export const distilleryNames = pgTable(
  "distillery_names",
  {
    id: serial("id").primaryKey(),
    distilleryId: integer("distillery_id")
      .notNull()
      .references(() => distilleries.id, { onDelete: "cascade" }),
    name: citext("name").notNull(),
    yearFrom: integer("year_from"),
    yearTo: integer("year_to"),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("distillery_names_distillery_idx").on(t.distilleryId),
    unique("distillery_names_distillery_name_unique").on(t.distilleryId, t.name),
    check("distillery_names_years_check", sql`${t.yearFrom} IS NULL OR ${t.yearTo} IS NULL OR ${t.yearFrom} <= ${t.yearTo}`),
  ],
);

export const expressionMashbills = pgTable(
  "expression_mashbills",
  {
    expressionId: integer("expression_id")
      .notNull()
      .references(() => expressions.id, { onDelete: "cascade" }),
    mashbillId: integer("mashbill_id")
      .notNull()
      .references(() => mashbills.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    sharePct: pct("share_pct"),
    // Which of the label's distilleries made this mashbill. Only meaningful
    // — and only ever set — when the label has more than one distillery;
    // with exactly one, that distillery is the automatic answer and this
    // stays NULL (issue #13).
    distilleryId: integer("distillery_id").references(() => distilleries.id, { onDelete: "set null" }),
    /** The owner worked out that this label uses this mashbill; the label does not say so. Independent of Secret, Generic and Partial. */
    isInferred: boolean("is_inferred").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.expressionId, t.mashbillId] })],
);

export const expressionFinishes = pgTable(
  "expression_finishes",
  {
    expressionId: integer("expression_id")
      .notNull()
      .references(() => expressions.id, { onDelete: "cascade" }),
    finishId: integer("finish_id")
      .notNull()
      .references(() => finishes.id, { onDelete: "cascade" }),
    /** Sequence for double finishes. */
    position: integer("position").notNull().default(0),
    months: integer("months"),
    /** Computed from the pairs below when every pair has a share; the save path writes it. */
    sharePct: pct("share_pct"),
  },
  (t) => [primaryKey({ columns: [t.expressionId, t.finishId] })],
);

/**
 * Which finish went on which mashbill of a label, and that combination's share of the blend.
 * `finishId` NULL is the unfinished portion of that mashbill. Both foreign keys are composite and
 * cascade, so taking a mashbill or a finish off the label takes its pairs with it.
 */
export const expressionFinishMashbills = pgTable(
  "expression_finish_mashbills",
  {
    id: serial("id").primaryKey(),
    expressionId: integer("expression_id").notNull(),
    mashbillId: integer("mashbill_id").notNull(),
    finishId: integer("finish_id"),
    sharePct: pct("share_pct"),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    foreignKey({ columns: [t.expressionId, t.mashbillId], foreignColumns: [expressionMashbills.expressionId, expressionMashbills.mashbillId] }).onDelete("cascade"),
    foreignKey({ columns: [t.expressionId, t.finishId], foreignColumns: [expressionFinishes.expressionId, expressionFinishes.finishId] }).onDelete("cascade"),
    uniqueIndex("expression_finish_mashbills_pair_unique").on(t.expressionId, t.mashbillId, sql`coalesce(${t.finishId}, 0)`),
    check("expression_finish_mashbills_share_check", sql`${t.sharePct} IS NULL OR (${t.sharePct} >= 0 AND ${t.sharePct} <= 100)`),
  ],
);

/**
 * TTB label approvals (COLAs) behind a label (SPEC M11). Several per label:
 * each proof, size, relabel and pick is approved separately. The fetched
 * columns copy the public registry record and are refreshed on demand.
 */
export const expressionColas = pgTable(
  "expression_colas",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    /** Held to the owner by a composite FK to expressions(id, owner_id) in the migration. */
    expressionId: integer("expression_id").notNull(),
    ttbId: text("ttb_id").notNull(),
    position: integer("position").notNull().default(0),
    note: text("note"),

    status: text("status"),
    brandName: text("brand_name"),
    fancifulName: text("fanciful_name"),
    classTypeCode: text("class_type_code"),
    classType: text("class_type"),
    originCode: text("origin_code"),
    origin: text("origin"),
    isImported: boolean("is_imported"),
    applicantName: text("applicant_name"),
    applicantAddress: text("applicant_address"),
    permitNumber: text("permit_number"),
    serialNumber: text("serial_number"),
    approvedOn: date("approved_on"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    fetchError: text("fetch_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("expression_colas_ttb_id_check", sql`${t.ttbId} ~ '^[0-9]{14}$'`),
    unique("expression_colas_expression_ttb_unique").on(t.expressionId, t.ttbId),
    unique("expression_colas_id_owner_unique").on(t.id, t.ownerId),
    index("expression_colas_owner_idx").on(t.ownerId),
    index("expression_colas_ttb_idx").on(t.ttbId),
  ],
);

/** The approved label panels of one COLA, on the uploads volume like bottle photos. */
export const colaImages = pgTable(
  "cola_images",
  {
    id: serial("id").primaryKey(),
    colaId: integer("cola_id")
      .notNull()
      .references(() => expressionColas.id, { onDelete: "cascade" }),
    filePath: text("file_path").notNull(),
    thumbPath: text("thumb_path"),
    /** 1200px rendition for the label page; the full file keeps the scan's resolution. */
    displayPath: text("display_path"),
    /** TTB's image type: "Brand (front) or keg collar", "Back", "Other"… */
    panel: text("panel"),
    width: integer("width"),
    height: integer("height"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cola_images_cola_idx").on(t.colaId)],
);

// ------------------------------------------------------------
// Bottles (the physical unit)
// ------------------------------------------------------------

export const bottles = pgTable(
  "bottles",
  {
    id: serial("id").primaryKey(),
    /** The account this belongs to. Everything but categories is per-user. */
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    expressionId: integer("expression_id")
      .notNull()
      .references(() => expressions.id, { onDelete: "restrict" }),
    /** Which older name of the label this bottle carries; NULL = its current name. */
    expressionNameId: integer("expression_name_id").references((): AnyPgColumn => expressionNames.id, {
      onDelete: "set null",
    }),

    /** Which vintage of the label this is; NULL = none chosen (batch below may still say). */
    releaseId: integer("release_id").references((): AnyPgColumn => expressionReleases.id, { onDelete: "set null" }),

    // ---- Release identity (M7). Here, not on the label, because these vary
    // barrel to barrel — six picks of one Weller 12 are six bottles of one
    // product, and putting these upstream forced a duplicate product per pick.
    batch: text("batch"),
    releaseYear: integer("release_year"),
    isSingleBarrel: boolean("is_single_barrel").notNull().default(false),
    isSingleBarrelPick: boolean("is_single_barrel_pick").notNull().default(false),
    barrelNumber: text("barrel_number"),
    bottleCount: integer("bottle_count"),
    pickName: text("pick_name"),
    pickedBy: text("picked_by"),
    barrelFilledOn: date("barrel_filled_on"),
    bottledOn: date("bottled_on"),
    warehouse: text("warehouse"),
    rickFloor: text("rick_floor"),

    // ---- Overrides. NULL inherits from the label, resolved in bottle_list
    // rather than copied on save, so correcting the label still flows through.
    /** In mL; one vintage can come in several sizes, so a bottle may differ from its label. */
    sizeMl: integer("size_ml"),
    proof: pct("proof"),
    abv: pct("abv").generatedAlwaysAs(sql`(proof / 2.0)`),
    ageYears: numeric("age_years", { precision: 4, scale: 1 }),
    ageYearsSource: text("age_years_source").notNull().default("entered").$type<"entered" | "derived">(),
    ageMonths: integer("age_months"),
    ageDays: integer("age_days"),
    ageStatement: text("age_statement"),
    /** Null uses the label's class or designation. */
    tequilaClass: text("tequila_class"),
    brandyGrade: text("brandy_grade"),
    /** Gin bottles inherit the label's aged state but may override NAS. */
    ginIsNas: boolean("gin_is_nas"),

    // Acquisition
    pricePaid: money("price_paid"),
    storeId: integer("store_id").references(() => stores.id, { onDelete: "set null" }),
    dateAcquired: date("date_acquired"),
    acquisition: text("acquisition").notNull().default("purchase").$type<Acquisition>(),
    acquisitionNotes: text("acquisition_notes"),

    // State
    isOpen: boolean("is_open").notNull().default(false),
    dateOpened: date("date_opened"),
    fillPct: smallint("fill_pct").notNull().default(100),
    dateKilled: date("date_killed"),
    status: text("status").notNull().default("owned").$type<BottleStatus>(),

    location: text("location"),
    isFavorite: boolean("is_favorite").notNull().default(false),
    notes: text("notes"),
    /** Muted from What to drink tonight and Roulette while this is after today; it lapses by itself. */
    mutedUntil: date("muted_until"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("bottles_expression_idx").on(t.expressionId),
    index("bottles_expression_name_idx").on(t.expressionNameId),
    index("bottles_release_idx").on(t.releaseId),
    index("bottles_store_idx").on(t.storeId),
    index("bottles_status_idx").on(t.status),
    index("bottles_owner_idx").on(t.ownerId),
    check("bottles_fill_pct_check", sql`${t.fillPct} BETWEEN 0 AND 100`),
  ],
);

export const bottleImages = pgTable(
  "bottle_images",
  {
    id: serial("id").primaryKey(),
    bottleId: integer("bottle_id")
      .notNull()
      .references(() => bottles.id, { onDelete: "cascade" }),
    /** Relative to the uploads volume. */
    filePath: text("file_path").notNull(),
    thumbPath: text("thumb_path"),
    /** Whether the photo is a cutout. Null: not yet known. */
    isCutout: boolean("is_cutout"),
    caption: text("caption"),
    /** Label/product shot vs. a personal photo (SPEC §19: catalog info vs. photos of the object's life). */
    kind: text("kind").notNull().default("life").$type<PhotoKind>(),
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bottle_images_one_primary").on(t.bottleId).where(sql`${t.isPrimary}`),
  ],
);

/**
 * A bottle's own order of its photos and its hidden label and vintage photos (phase 5C, 5D). A row refers to exactly one of: one of the
 * bottle's own photos, one of its label's gallery photos, or the photo of its vintage; an own photo cannot be hidden. A bottle with no rows keeps the default order.
 * The card photo in `bottle_list` is chosen by the SQL function `bottle_hero_photo`, which applies the same rule as
 * src/lib/bottles/photo-layout.ts.
 */
export const bottlePhotoLayout = pgTable(
  "bottle_photo_layout",
  {
    id: serial("id").primaryKey(),
    bottleId: integer("bottle_id")
      .notNull()
      .references(() => bottles.id, { onDelete: "cascade" }),
    bottleImageId: integer("bottle_image_id").references(() => bottleImages.id, { onDelete: "cascade" }),
    labelPhotoId: integer("label_photo_id").references(() => expressionPhotos.id, { onDelete: "cascade" }),
    /** The photo of the vintage the bottle is from, by the vintage's id; counts only while it is the bottle's current release and has a photo. */
    releaseId: integer("release_id").references(() => expressionReleases.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bottle_photo_layout_bottle_idx").on(t.bottleId),
    uniqueIndex("bottle_photo_layout_image_unique").on(t.bottleId, t.bottleImageId).where(sql`${t.bottleImageId} IS NOT NULL`),
    uniqueIndex("bottle_photo_layout_label_unique").on(t.bottleId, t.labelPhotoId).where(sql`${t.labelPhotoId} IS NOT NULL`),
    uniqueIndex("bottle_photo_layout_release_unique").on(t.bottleId, t.releaseId).where(sql`${t.releaseId} IS NOT NULL`),
    check("bottle_photo_layout_one_photo", sql`num_nonnulls(${t.bottleImageId}, ${t.labelPhotoId}, ${t.releaseId}) = 1`),
    check("bottle_photo_layout_hide_not_own", sql`NOT ${t.hidden} OR ${t.bottleImageId} IS NULL`),
  ],
);

/** Where a tasting happened. A bottle of your own is "owned"; the rest are pours from elsewhere. */
export const TASTING_SOURCES = ["owned", "bar", "bottle_share", "sample", "store_pour"] as const;
export type TastingSource = (typeof TASTING_SOURCES)[number];

/**
 * A tasting belongs to a label; the bottle is optional, so a pour of a bottle you do not own can be kept (SPEC M9).
 * Composite foreign keys in the migration hold the label to the owner and the bottle to the label. Deleting a bottle
 * keeps its tastings on the label (the bottle id is cleared); deleting the label deletes them.
 */
export const tastingNotes = pgTable(
  "tasting_notes",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    /** Held to the owner by a composite FK to expressions(id, owner_id) in the migration. */
    expressionId: integer("expression_id").notNull(),
    /** Held to the label by a composite FK to bottles(id, expression_id) in the migration. */
    bottleId: integer("bottle_id"),
    source: text("source").notNull().default("owned").$type<TastingSource>(),
    /** Where it was drunk, in the user's words: a bar, a friend's kitchen. */
    tastedAt: text("tasted_at"),
    tastedOn: date("tasted_on").notNull().default(sql`CURRENT_DATE`),
    rating: numeric("rating", { precision: 3, scale: 1 }),
    nose: text("nose"),
    palate: text("palate"),
    finish: text("finish"),
    overall: text("overall"),
    /** Descriptor keys from the label's flavor wheel (src/lib/tasting-wheels). */
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tasting_notes_bottle_idx").on(t.bottleId),
    index("tasting_notes_expression_idx").on(t.expressionId, t.tastedOn.desc()),
    index("tasting_notes_owner_idx").on(t.ownerId, t.tastedOn.desc(), t.id.desc()),
    check("tasting_notes_rating_check", sql`${t.rating} BETWEEN 0 AND 10`),
    check("tasting_notes_source_check", sql`${t.source} IN ('owned', 'bar', 'bottle_share', 'sample', 'store_pour')`),
  ],
);

/** Optional pour log. If you use it, fill_pct can be recomputed from it. */
export const pours = pgTable(
  "pours",
  {
    id: serial("id").primaryKey(),
    bottleId: integer("bottle_id")
      .notNull()
      .references(() => bottles.id, { onDelete: "cascade" }),
    pouredAt: timestamp("poured_at", { withTimezone: true }).notNull().defaultNow(),
    amountMl: numeric("amount_ml", { precision: 6, scale: 2 }),
    occasion: text("occasion"),
  },
  (t) => [index("pours_bottle_idx").on(t.bottleId)],
);

export const tags = pgTable("tags", {
  id: serial("id").primaryKey(),
  /** The account this belongs to. Everything but categories is per-user. */
  ownerId: integer("owner_id")
    .notNull()
    .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  name: citext("name").notNull(),
  slug: text("slug").notNull(),
  color: text("color"),
}, (t) => [
  index("tags_owner_idx").on(t.ownerId),
  unique("tags_owner_name_unique").on(t.ownerId, t.name),
  unique("tags_owner_slug_unique").on(t.ownerId, t.slug),
]);

export const bottleTags = pgTable(
  "bottle_tags",
  {
    bottleId: integer("bottle_id")
      .notNull()
      .references(() => bottles.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.bottleId, t.tagId] })],
);

// ------------------------------------------------------------
// Groups (personal, curated collections — not saved filters. DESIGN.md §15:
// "The database tells you what you own. Groups tell you what it means.")
// ------------------------------------------------------------

export const groups = pgTable("groups", {
  id: serial("id").primaryKey(),
  /** The account this belongs to. Everything but categories is per-user. */
  ownerId: integer("owner_id")
    .notNull()
    .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  name: citext("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  coverImagePath: text("cover_image_path"),
  /**
   * A smart group: the Collection's filters as a query string ("pick=1&store=3"),
   * and its bottles are whatever those filters match today. Null for a
   * hand-picked group, whose bottles live in group_bottles.
   */
  filterQuery: text("filter_query"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (t) => [
  index("groups_owner_idx").on(t.ownerId),
  unique("groups_owner_name_unique").on(t.ownerId, t.name),
  unique("groups_owner_slug_unique").on(t.ownerId, t.slug),
]);

export const groupBottles = pgTable(
  "group_bottles",
  {
    groupId: integer("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    bottleId: integer("bottle_id")
      .notNull()
      .references(() => bottles.id, { onDelete: "cascade" }),
    /** Entry order — groups arrange bottles in clusters, not a sorted table. */
    position: integer("position").notNull().default(0),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.bottleId] }), index("group_bottles_bottle_idx").on(t.bottleId)],
);

// ------------------------------------------------------------
// Backups
// ------------------------------------------------------------

/**
 * Single row (id is always 1), so the schedule lives in the same database it
 * protects rather than in a config file the admin UI can't reach. The app
 * itself runs the backup — see src/lib/backup — so this is the only
 * persisted state a restart needs to pick the schedule back up.
 */
export const backupSettings = pgTable("backup_settings", {
  id: integer("id").primaryKey().default(1),
  enabled: boolean("enabled").notNull().default(false),
  intervalHours: integer("interval_hours").notNull().default(24),
  keep: integer("keep").notNull().default(14),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastRunOk: boolean("last_run_ok"),
  lastRunError: text("last_run_error"),
});

// ------------------------------------------------------------
// Accounts (Better Auth)
// ------------------------------------------------------------

export const USER_ROLES = ["admin", "member"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * Property names are Better Auth's field names (its Drizzle adapter looks
 * columns up by them); the SQL names stay snake_case like the rest of the
 * schema. Better Auth hands serial IDs to the app as strings.
 */
export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    email: citext("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    username: citext("username").notNull().unique(),
    displayUsername: text("display_username"),
    role: text("role").notNull().default("member").$type<UserRole>(),
    /** "Deactivated" in the UI. Better Auth revokes every session on ban. */
    banned: boolean("banned").notNull().default(false),
    banReason: text("ban_reason"),
    banExpires: timestamp("ban_expires", { withTimezone: true }),
    /** Set on generated passwords; the app routes to /account/setup until cleared. */
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [check("users_role_check", sql`${t.role} IN ('admin', 'member')`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Signed with SESSION_SECRET in the cookie, so a backup alone cannot be replayed. */
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    /** Admin plugin column. Impersonation is disabled, so this stays null. */
    impersonatedBy: text("impersonated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** One row per way to sign in: 'credential' holds the password hash; each linked SSO identity is another. */
export const accounts = pgTable(
  "accounts",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("accounts_user_idx").on(t.userId),
    unique("accounts_provider_account_unique").on(t.providerId, t.accountId),
  ],
);

/** Short-lived tokens: password reset links, email verification, SSO state. */
export const verifications = pgTable(
  "verifications",
  {
    id: serial("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/**
 * Attempts through the iOS app's own sign-in route (no Turnstile check), so the guessing itself is slowed. `key` is a
 * hash of the lowercased username, kept for names that don't exist too.
 */
export const appSignInAttempts = pgTable(
  "app_sign_in_attempts",
  {
    key: text("key").primaryKey(),
    failures: integer("failures").notNull().default(0),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }).notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [index("app_sign_in_attempts_last_attempt_idx").on(t.lastAttemptAt)],
);

/** Better Auth's two-factor plugin: the TOTP secret and hashed backup codes. */
export const twoFactors = pgTable(
  "two_factors",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    verified: boolean("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [index("two_factors_user_idx").on(t.userId), index("two_factors_secret_idx").on(t.secret)],
);

/** Better Auth's passkey plugin: one row per registered WebAuthn credential. */
export const passkeys = pgTable(
  "passkeys",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    credentialID: text("credential_id").notNull().unique(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("passkeys_user_idx").on(t.userId)],
);

/**
 * Earlier password hashes, written by a trigger on accounts (migration 0017)
 * whenever a password changes, so an old one cannot be chosen again.
 */
export const passwordHistory = pgTable(
  "password_history",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("password_history_user_idx").on(t.userId, t.id.desc())],
);

/**
 * Per-account preferences, set on the Configuration page. No row means every
 * default; a row is written the first time something is changed.
 */
export const userPreferences = pgTable("user_preferences", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** "Add bottle" opens the search-first page that saves a label and its bottle together. */
  searchFirstAdd: boolean("search_first_add").notNull().default(false),
  /** ISO 4217 code prices are shown and entered in. Display only: amounts are never converted. */
  currency: text("currency").notNull().default("USD"),
});

// ------------------------------------------------------------
// Email and single sign-on (configured from the admin pages)
// ------------------------------------------------------------

/** Single row. The password is encrypted with SESSION_SECRET. */
export const smtpSettings = pgTable("smtp_settings", {
  id: integer("id").primaryKey().default(1),
  host: text("host").notNull(),
  port: integer("port").notNull().default(587),
  secure: boolean("secure").notNull().default(false),
  username: text("username"),
  passwordEncrypted: text("password_encrypted"),
  fromAddress: text("from_address").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const SSO_KINDS = ["oidc", "google"] as const;
export type SsoKind = (typeof SSO_KINDS)[number];

/** OIDC providers people can link and sign in with. The secret is encrypted with SESSION_SECRET. */
export const ssoProviders = pgTable("sso_providers", {
  id: serial("id").primaryKey(),
  /** Also the callback URL's last segment, so it never changes once set. */
  providerId: text("provider_id").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("oidc").$type<SsoKind>(),
  discoveryUrl: text("discovery_url").notNull(),
  clientId: text("client_id").notNull(),
  clientSecretEncrypted: text("client_secret_encrypted").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// ------------------------------------------------------------
// Convenience view: the flat list for the grid page
// ------------------------------------------------------------

/**
 * Created by a hand-written migration (drizzle-kit does not round-trip the
 * correlated sub-selects cleanly), so it is declared `.existing()` here and
 * only used for reads.
 */
export const bottleList = pgView("bottle_list", {
  id: integer("id").notNull(),
  ownerId: integer("owner_id").notNull(),
  status: text("status").notNull().$type<BottleStatus>(),
  isOpen: boolean("is_open").notNull(),
  fillPct: smallint("fill_pct").notNull(),
  pricePaid: money("price_paid"),
  dateAcquired: date("date_acquired"),
  dateOpened: date("date_opened"),
  isFavorite: boolean("is_favorite").notNull(),
  storeId: integer("store_id"),
  /** The release's name when one is chosen, else the bottle's own batch. */
  batch: text("batch"),
  releaseYear: integer("release_year"),
  isSingleBarrel: boolean("is_single_barrel").notNull(),
  isSingleBarrelPick: boolean("is_single_barrel_pick").notNull(),
  pickName: text("pick_name"),
  barrelFilledOn: date("barrel_filled_on"),
  bottledOn: date("bottled_on"),
  expressionId: integer("expression_id").notNull(),
  expressionName: citext("expression_name").notNull(),
  /** Already resolved: the bottle's own value, then its release's, then the label's. */
  proof: pct("proof"),
  abv: pct("abv"),
  ageYears: numeric("age_years", { precision: 4, scale: 1 }),
  ageMonths: integer("age_months"),
  ageDays: integer("age_days"),
  ageStatement: text("age_statement"),
  /** True when the value above came from the release or label rather than the bottle. */
  proofInherited: boolean("proof_inherited").notNull(),
  ageInherited: boolean("age_inherited").notNull(),
  msrp: money("msrp"),
  brandId: integer("brand_id").notNull(),
  brand: citext("brand").notNull(),
  categoryId: integer("category_id").notNull(),
  category: citext("category").notNull(),
  /** The category's top-level bucket (whiskey, rum, agave…) — what category color keys off, not the display name. */
  fieldGroup: text("field_group").notNull().$type<FieldGroup>(),
  store: citext("store"),
  distilleries: text("distilleries"),
  /** The same distilleries with each one's per-label flag, for tables that colour an inferred one. */
  distilleryLinks: jsonb("distillery_links").$type<Array<{ name: string; inferred: boolean }> | null>(),
  finishes: text("finishes"),
  avgRating: numeric("avg_rating", { precision: 3, scale: 1 }),
  thumbPath: text("thumb_path"),
  /** Whether the photo behind `thumbPath` is a cutout. Null: no photo, or not yet known. */
  thumbIsCutout: boolean("thumb_is_cutout"),
  /**
   * Weighted tsvector over brand, expression, distilleries, finishes, store
   * and every note attached to the bottle (SPEC M6). Declared as text because
   * Drizzle has no tsvector type and nothing here ever reads the value — it is
   * only ever matched against, in raw SQL.
   */
  search: text("search"),
  /** The same corpus as plain text, for the substring arm of the search. */
  searchText: text("search_text"),
  releaseId: integer("release_id"),
  /** The chosen release's name; `batch` above already falls back to it. */
  releaseName: citext("release_name"),
}).existing();

// ------------------------------------------------------------
// Enumerated text values. Kept as text in Postgres so adding a value is a
// data change, not a migration; narrowed here and validated with Zod.
// ------------------------------------------------------------

export const FIELD_GROUPS = ["whiskey", "rum", "agave", "brandy", "gin", "vodka", "amaro", "liqueur", "other"] as const;
export type FieldGroup = (typeof FIELD_GROUPS)[number];

export const FINISH_TYPES = ["wood", "wine", "fortified", "beer", "spirit", "other"] as const;
export type FinishType = (typeof FINISH_TYPES)[number];

export const ACQUISITIONS = ["purchase", "gift", "trade", "allocation", "lottery", "secondary"] as const;
export type Acquisition = (typeof ACQUISITIONS)[number];

export const BOTTLE_STATUSES = ["owned", "open", "killed", "sold", "traded", "wishlist", "sampled"] as const;
export type BottleStatus = (typeof BOTTLE_STATUSES)[number];

export const STILL_TYPES = ["pot", "column", "blend", "coffey", "3-chamber", "clay-pot"] as const;
/** Scotch whisky regions, as a label or a distillery names them. */
export const SCOTCH_REGIONS = ["Speyside", "Highland", "Lowland", "Islay", "Campbeltown", "Islands"] as const;
/** What the rum is made from. */
export const RUM_BASES = ["molasses", "sugarcane", "honey", "other"] as const;
/** Barrel char, lightest to heaviest. Null in the database means unknown. */
export const CHAR_LEVELS = ["none", "toasted", "1", "2", "3", "4"] as const;
export type CharLevel = (typeof CHAR_LEVELS)[number];
export const CHAR_LEVEL_LABELS: Record<CharLevel, string> = {
  none: "No Char",
  toasted: "Toasted",
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
};

export type StillType = (typeof STILL_TYPES)[number];

export const PHOTO_KINDS = ["catalog", "life"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

export type Category = typeof categories.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type Brand = typeof brands.$inferSelect;
export type Distillery = typeof distilleries.$inferSelect;
export type Mashbill = typeof mashbills.$inferSelect;
export type Finish = typeof finishes.$inferSelect;
export type Cooperage = typeof cooperages.$inferSelect;
export type Store = typeof stores.$inferSelect;
export type Expression = typeof expressions.$inferSelect;
export type Bottle = typeof bottles.$inferSelect;
export type BottleImage = typeof bottleImages.$inferSelect;
export type TastingNote = typeof tastingNotes.$inferSelect;
export type BottleListRow = typeof bottleList.$inferSelect;
export type Group = typeof groups.$inferSelect;

// ------------------------------------------------------------
// Tournaments (docs/superpowers/specs/2026-10-13-tournament-design.md)
// ------------------------------------------------------------

export type TournamentStatus = "draft" | "active" | "complete";
export type HeatStatus = "pending" | "decided" | "bye";

export const tournaments = pgTable(
  "tournaments",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: text("status").notNull().default("draft").$type<TournamentStatus>(),
    /** One flight size per tournament, 2 to 6. */
    heatSize: smallint("heat_size").notNull(),
    seeding: text("seeding").notNull().default("similar").$type<"similar" | "random">(),
    /** What flights are matched on, highest priority first: each of the five keys exactly once. */
    groupOrder: text("group_order").array().notNull().default(sql`'{proof,mashbill,distillery,age,finish}'::text[]`),
    blind: boolean("blind").notNull().default(false),
    /** How the field was chosen, for display only. */
    fieldNote: text("field_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("tournaments_owner_idx").on(t.ownerId, t.createdAt.desc()),
    check("tournaments_status_check", sql`${t.status} IN ('draft', 'active', 'complete')`),
    check("tournaments_heat_size_check", sql`${t.heatSize} BETWEEN 2 AND 6`),
    check("tournaments_seeding_check", sql`${t.seeding} IN ('similar', 'random')`),
  ],
);

/**
 * A bottle (bottleId and its label), a label with no bottle (expressionId only), or ad hoc (neither).
 * `displayName` is a snapshot, so history survives deletion. The owner's own bottle and label are held by composite
 * foreign keys in the migration: `(expression_id, owner_id)` and `(bottle_id, expression_id)`.
 */
export const tournamentEntries = pgTable(
  "tournament_entries",
  {
    id: serial("id").primaryKey(),
    tournamentId: integer("tournament_id").notNull(),
    ownerId: integer("owner_id").notNull(),
    bottleId: integer("bottle_id"),
    expressionId: integer("expression_id"),
    displayName: text("display_name").notNull(),
    status: text("status").notNull().default("active").$type<"active" | "withdrawn">(),
    seed: integer("seed").notNull().default(0),
  },
  (t) => [
    index("tournament_entries_tournament_idx").on(t.tournamentId),
    uniqueIndex("tournament_entries_bottle_unique").on(t.tournamentId, t.bottleId).where(sql`${t.bottleId} IS NOT NULL`),
    check("tournament_entries_status_check", sql`${t.status} IN ('active', 'withdrawn')`),
  ],
);

export const tournamentHeats = pgTable(
  "tournament_heats",
  {
    id: serial("id").primaryKey(),
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    round: smallint("round").notNull(),
    slot: smallint("slot").notNull(),
    /** Set only when the owner renames the heat; the generated label is computed on read. */
    label: text("label"),
    status: text("status").notNull().default("pending").$type<HeatStatus>(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: integer("decided_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  },
  (t) => [
    unique("tournament_heats_round_slot_unique").on(t.tournamentId, t.round, t.slot),
    check("tournament_heats_status_check", sql`${t.status} IN ('pending', 'decided', 'bye')`),
  ],
);

export const tournamentHeatEntries = pgTable(
  "tournament_heat_entries",
  {
    heatId: integer("heat_id").notNull(),
    entryId: integer("entry_id").notNull(),
    tournamentId: integer("tournament_id").notNull(),
    /** 1 is best; null until the heat is decided, and always null in a bye. */
    place: smallint("place"),
    /** The glass the entry is poured into in a blind heat (A to F). */
    glass: text("glass"),
  },
  (t) => [
    primaryKey({ columns: [t.heatId, t.entryId] }),
    index("tournament_heat_entries_entry_idx").on(t.entryId),
    uniqueIndex("tournament_heat_entries_place_unique").on(t.heatId, t.place).where(sql`${t.place} IS NOT NULL`),
    uniqueIndex("tournament_heat_entries_glass_unique").on(t.heatId, t.glass).where(sql`${t.glass} IS NOT NULL`),
  ],
);

// ------------------------------------------------------------
// Housekeeping
// ------------------------------------------------------------

/**
 * What the owner decided on the Housekeeping page, so a question is not asked again. `scope` names the question
 * ('duplicate:brands', later 'ttb' and 'gap:...'); `key` names the thing ('3:9' for a pair, an id for a record).
 */
export const housekeepingDismissals = pgTable(
  "housekeeping_dismissals",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("housekeeping_dismissals_unique").on(t.ownerId, t.scope, t.key),
    index("housekeeping_dismissals_owner_scope_idx").on(t.ownerId, t.scope),
  ],
);

/**
 * A record of each merge: what was kept, what was removed, what moved. A merge cannot be undone; this is what a
 * mistaken one is repaired from. Names are copied because the removed row is gone.
 */
export const housekeepingMerges = pgTable(
  "housekeeping_merges",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    survivorId: integer("survivor_id").notNull(),
    survivorName: text("survivor_name").notNull(),
    removedId: integer("removed_id").notNull(),
    removedName: text("removed_name").notNull(),
    moved: jsonb("moved").$type<Array<{ label: string; count: number }>>().notNull().default(sql`'[]'::jsonb`),
    adopted: jsonb("adopted").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("housekeeping_merges_owner_idx").on(t.ownerId, t.createdAt.desc())],
);
