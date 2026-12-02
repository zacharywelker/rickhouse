import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import type { FieldGroup } from "@/db/schema";
import { BOTTLE_STATUSES, bottleImages, bottles, brands, categories, expressionReleases, expressions, stores } from "@/db/schema";
import { newBottleValues } from "@/lib/bottles/new-bottle";
import { bottlePatchSchema } from "@/lib/bottles/patch-schema";
import { updateBottle } from "@/lib/bottles/state";
import { colaFilesForExpression, deleteColaFiles } from "@/lib/cola/store";
import { mapDbError, pgCode } from "@/lib/db-errors";
import { deleteStoredImage } from "@/lib/images";
import { deleteStoredPhotos, releaseById, releasePhotosOfLabel, saveRelease } from "@/lib/releases-store";
import { ensureBrand } from "@/lib/expressions/brand";
import { patchLabel } from "@/lib/expressions/label-patch";
import { bulkLabelPatchBody } from "@/lib/expressions/label-patch-body";
import { categoryKindsById } from "@/lib/expressions/queries";
import type { CategoryKind } from "@/lib/expressions/rules";
import { expressionSchema } from "@/lib/expressions/schema";
import { fieldErrorsOf, flavorMissing, labelValues, LabelRejected, linksFrom, writeLabel, type Tx } from "@/lib/expressions/save";
import { parseReleaseRows, type ReleaseInput } from "@/lib/releases";
import { derivedAge } from "./age-derive";
import { ensureCooperage, ensureStore, ensureVintage, takeBack } from "./reference-rows";
import { fieldGroupForCategory } from "@/lib/expressions/queries";
import { lockedLabelPhotoFiles } from "@/lib/expressions/label-photos";

/**
 * The server half of the bulk editor, one row at a time, in the signed-in account (`ownerId`). A row is a label, a
 * bottle, or a label with its first bottle. Three requests, and they do different things on purpose:
 *
 * - `createRow` makes a new label and/or bottle, creating the brand and label if they are new. Everything in one
 *   transaction: a row that fails leaves no stray brand or label behind.
 * - `patchBottleRow` changes only the bottle columns sent. It cannot carry a label's facts. Changing its label moves it.
 * - `patchLabelRow` changes only the label facts sent: the one way a label shared by several bottles changes.
 *
 * Nothing here trusts the browser. Every id is checked against `ownerId`, an unknown field is refused, and a
 * request that fails says which field failed.
 */

export type RowFailure = {
  ok: false;
  kind: "invalid" | "gone" | "name_taken";
  error: string;
  fieldErrors: Record<string, string>;
  /** For `name_taken`: the label the name collides with. */
  existing?: { id: number; title: string };
};

export type CreateOutcome =
  | {
      ok: true;
      brandId: number;
      labelId: number;
      bottleId: number | null;
      created: { brand: boolean; label: boolean; bottle: boolean };
      /** The label already existed, so the label facts sent with this row were not used. */
      labelFactsIgnored: boolean;
    }
  | RowFailure;

/** `moved`: the label's values that went to the bottle (a bottle marked a single barrel or private selection late), as text, so the sheet can offer Undo. */
export type PatchOutcome = { ok: true; moved?: Record<string, string> } | RowFailure;

const failure = (kind: RowFailure["kind"], error: string, fieldErrors: Record<string, string> = {}): RowFailure => ({ ok: false, kind, error, fieldErrors });
const invalidField = (field: string, message: string) => failure("invalid", message, { [field]: message });

/**
 * A store or cooperage can be named in a cell instead of picked (`storeName`, `cooperageName`): it is found, or made if
 * it is new. A name next to the id it would replace is a mistake in the request, not a choice to make for it.
 */
const newName = z.string().trim().min(1, "Enter a name.").max(120, "Keep this under 120 characters.");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Takes `key` (a name) out of `body` and returns the cleaned name, or a failure. Undefined when it was not sent. */
function takeName(body: Record<string, unknown>, key: string, idKey: string): { name?: string; failure?: RowFailure } {
  if (!(key in body)) return {};
  const raw = body[key];
  delete body[key];
  const parsed = newName.safeParse(raw);
  if (!parsed.success) return { failure: invalidField(key, parsed.error.issues[0]?.message ?? "Enter a name.") };
  if (body[idKey] !== undefined) return { failure: invalidField(key, `Send ${idKey} or ${key}, not both.`) };
  return { name: parsed.data };
}

/** Thrown inside a transaction to roll it back with a failure the person can fix. */
class Rejected extends Error {
  constructor(readonly outcome: RowFailure) {
    super(outcome.error);
  }
}

function invalidFrom(issues: ReadonlyArray<{ code?: string; path: PropertyKey[]; message: string }>): RowFailure {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const [first, second] = issue.path;
    // A choice that matched neither shape (an id, or a name) reads as the one thing it was for.
    let key = typeof first === "string" ? first : "";
    if (first === "label" && second === "name") key = "label";
    if (first === "label" && second === "categoryId") key = "categoryId";
    if (key && !(key in fieldErrors)) {
      fieldErrors[key] = issue.code === "invalid_union" ? (key === "brand" ? "Choose a brand or enter a new one." : "Choose a label or enter a new one.") : issue.message;
    }
  }
  const message = Object.values(fieldErrors)[0] ?? issues[0]?.message ?? "Please check the highlighted fields.";
  return failure("invalid", message, fieldErrors);
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

const posInt = z.number().int().positive();
const newRowSchema = z
  .object({
    brand: z.union([
      z.object({ id: posInt }).strict(),
      z.object({ name: z.string().trim().min(1, "Enter a brand.").max(120, "Keep this under 120 characters.") }).strict(),
    ]),
    label: z.union([
      z.object({ id: posInt }).strict(),
      z
        .object({
          name: z.string().trim().min(1, "Enter a label name.").max(160, "Keep this under 160 characters."),
          categoryId: posInt,
          facts: z.record(z.string(), z.unknown()).optional(),
        })
        .strict(),
    ]),
    /** A vintage of the label: an existing one by id, or one to make by name (and the proof and age typed into the row). */
    vintage: z
      .union([
        z.object({ id: posInt }).strict(),
        z.object({ name: z.string().trim().min(1, "Enter a vintage.").max(160, "Keep this under 160 characters."), facts: z.record(z.string(), z.string()).optional() }).strict(),
      ])
      .optional(),
    bottle: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

type Spirit = { kind: CategoryKind; ginAged: boolean; group: FieldGroup };

/**
 * A new row: a label (chosen, or named and created) under a brand (chosen, or named and created), and a bottle on it
 * if `bottle` is sent. A label that is chosen by id takes no facts; one that is named and already exists under the
 * brand is used as it is (`labelFactsIgnored` says so), which is how two rows for the same new label end up on one.
 */
export async function createRow(ownerId: number, raw: unknown): Promise<CreateOutcome> {
  const parsed = newRowSchema.safeParse(raw);
  if (!parsed.success) return invalidFrom(parsed.error.issues);
  const { brand, label, bottle, vintage } = parsed.data;
  // A new store or cooperage is named in the row; it is made inside the transaction below, with the label and bottle.
  const bottleBody = bottle ? { ...bottle } : undefined;
  const storeNamed = bottleBody ? takeName(bottleBody, "storeName", "storeId") : {};
  if (storeNamed.failure) return storeNamed.failure;
  const labelFacts = "name" in label && label.facts ? { ...label.facts } : undefined;
  const cooperageNamed = labelFacts ? takeName(labelFacts, "cooperageName", "cooperageId") : {};
  if (cooperageNamed.failure) return cooperageNamed.failure;

  // A whiskey's age statement fills the years in, as the forms do (and an entered age is never replaced).
  if (labelFacts && "name" in label) Object.assign(labelFacts, derivedAge(null, labelFacts, (await fieldGroupForCategory(label.categoryId)) === "whiskey"));

  // Everything that can be checked without writing is checked first.
  let links: ReturnType<typeof linksFrom> | null = null;
  if ("name" in label) {
    if ((await db.$count(categories, eq(categories.id, label.categoryId))) === 0) return invalidField("categoryId", "Choose a category.");
    const facts: Record<string, unknown> = { ...(labelFacts ?? {}), ...(cooperageNamed.name !== undefined ? { cooperageId: 1 } : {}) };
    // The brand is not known until it is found or created; its id is not what is being checked here.
    const checked = expressionSchema.safeParse({ ...facts, brandId: 1, categoryId: label.categoryId, name: label.name });
    if (!checked.success) return failure("invalid", checked.error.issues[0]?.message ?? "Please check the highlighted fields.", fieldErrorsOf(checked.error.issues));
    links = linksFrom(facts);
    const kind = (await categoryKindsById())[label.categoryId] ?? "other";
    if (await flavorMissing(label.categoryId, kind, links.ingredients)) return invalidField("ingredientLinks", "Add at least one flavor.");
  }

  try {
    return await db.transaction(async (tx): Promise<CreateOutcome> => {
      // The brand.
      let brandId: number;
      let createdBrand = false;
      if ("id" in brand) {
        if ((await tx.$count(brands, and(eq(brands.id, brand.id), eq(brands.ownerId, ownerId)))) === 0) {
          throw new Rejected(invalidField("brand", "Choose one of your brands."));
        }
        brandId = brand.id;
      } else {
        const made = await ensureBrand(tx, ownerId, brand.name);
        brandId = made.id;
        createdBrand = made.created;
      }

      // The label.
      let labelId: number;
      let spirit: Spirit;
      let createdLabel = false;
      let labelFactsIgnored = false;
      if ("id" in label) {
        const [row] = await tx
          .select({ id: expressions.id, brandId: expressions.brandId, categoryId: expressions.categoryId, isAgedGin: expressions.isAgedGin })
          .from(expressions)
          .where(and(eq(expressions.id, label.id), eq(expressions.ownerId, ownerId)))
          .limit(1);
        if (!row) throw new Rejected(invalidField("label", "Choose one of your labels."));
        if (row.brandId !== brandId) throw new Rejected(invalidField("label", "That label is not under this brand."));
        labelId = row.id;
        spirit = { kind: (await categoryKindsById(tx))[row.categoryId] ?? "other", ginAged: row.isAgedGin, group: await fieldGroupForCategory(row.categoryId, tx) };
      } else {
        const facts = { ...(labelFacts ?? {}) };
        if (cooperageNamed.name !== undefined) facts.cooperageId = (await ensureCooperage(tx, ownerId, cooperageNamed.name)).id;
        const made = await ensureLabel(tx, ownerId, brandId, label.name, label.categoryId, facts, links!);
        labelId = made.id;
        createdLabel = made.created;
        labelFactsIgnored = !made.created && Object.keys(labelFacts ?? {}).length + (cooperageNamed.name !== undefined ? 1 : 0) > 0;
        spirit = { kind: (await categoryKindsById(tx))[made.categoryId] ?? "other", ginAged: made.isAgedGin, group: await fieldGroupForCategory(made.categoryId, tx) };
      }

      // The bottle.
      let bottleId: number | null = null;
      if (bottleBody) {
        const [group] = await tx.select({ group: categories.fieldGroup }).from(expressions).innerJoin(categories, eq(categories.id, expressions.categoryId)).where(eq(expressions.id, labelId)).limit(1);
        Object.assign(bottleBody, derivedAge(null, bottleBody, group?.group === "whiskey"));
        if (storeNamed.name !== undefined) bottleBody.storeId = (await ensureStore(tx, ownerId, storeNamed.name)).id;
        // The bottle's vintage: one that is the label's, or one made here with what was typed into the row.
        if (vintage) {
          if ("id" in vintage) {
            if ((await tx.$count(expressionReleases, and(eq(expressionReleases.id, vintage.id), eq(expressionReleases.expressionId, labelId)))) === 0) throw new Rejected(invalidField("releaseId", "That vintage is not one of this label's."));
            bottleBody.releaseId = vintage.id;
          } else {
            bottleBody.releaseId = (await ensureVintage(tx, ownerId, labelId, vintage.name, vintage.facts ?? {})).id;
          }
        }
        const made = await newBottleValues(bottleBody, labelId, spirit, tx);
        if (!made.ok) throw new Rejected(failure("invalid", made.error, made.fieldErrors));
        if (made.values.storeId != null && (await tx.$count(stores, and(eq(stores.id, made.values.storeId), eq(stores.ownerId, ownerId)))) === 0) {
          throw new Rejected(invalidField("storeId", "Choose one of your stores."));
        }
        const [inserted] = await tx.insert(bottles).values({ ...made.values, ownerId }).returning({ id: bottles.id });
        bottleId = inserted!.id;
      }

      return { ok: true, brandId, labelId, bottleId, created: { brand: createdBrand, label: createdLabel, bottle: bottleId !== null }, labelFactsIgnored };
    });
  } catch (error: unknown) {
    if (error instanceof Rejected) return error.outcome;
    if (error instanceof LabelRejected) return invalidField("ingredientLinks", error.message);
    const shaped = mapDbError(error, { singular: "Label" });
    return failure("invalid", shaped.ok ? "Could not save this row." : shaped.error, shaped.ok ? {} : (shaped.fieldErrors ?? {}));
  }
}

/**
 * The label of this name under the brand, created if it is new. Safe when two saves of the same new label run at
 * once: the loser's insert fails on the unique key, which is rolled back to a savepoint and followed by a look at
 * what the winner made.
 */
async function ensureLabel(
  tx: Tx,
  ownerId: number,
  brandId: number,
  name: string,
  categoryId: number,
  facts: Record<string, unknown>,
  links: ReturnType<typeof linksFrom>,
): Promise<{ id: number; created: boolean; categoryId: number; isAgedGin: boolean }> {
  const find = async () => {
    const [row] = await tx
      .select({ id: expressions.id, categoryId: expressions.categoryId, isAgedGin: expressions.isAgedGin })
      .from(expressions)
      .where(and(eq(expressions.ownerId, ownerId), eq(expressions.brandId, brandId), eq(expressions.name, name)))
      .limit(1);
    return row ?? null;
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existing = await find();
    if (existing) return { ...existing, created: false };
    try {
      const made = await tx.transaction(async (savepoint) => {
        const input = expressionSchema.parse({ ...facts, brandId, categoryId, name });
        return { id: await writeLabel(savepoint, ownerId, null, await labelValues(input, ownerId, null, savepoint), links), isAgedGin: input.isAgedGin };
      });
      return { id: made.id, created: true, categoryId, isAgedGin: made.isAgedGin };
    } catch (error: unknown) {
      // Lost the race for the name, or for the slug: look again, and try again if it was only the slug.
      if (pgCode(error) !== "23505") throw error;
    }
  }
  throw new Error(`Could not create the label "${name}".`);
}

// ---------------------------------------------------------------------------
// Patch
// ---------------------------------------------------------------------------

/** Where a bottle is in its life, which the phone's request cannot send: the bulk editor's own part of a bottle patch. */
const lifeSchema = z
  .object({
    status: z.enum(BOTTLE_STATUSES),
    isOpen: z.boolean(),
    dateKilled: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date.").nullable(),
    isFavorite: z.boolean(),
  })
  .partial()
  .strict();

/**
 * Changes a bottle: only the columns sent, nothing else touched, so a sheet that is out of date cannot undo what was
 * changed elsewhere. A label's own facts are refused. `expressionId` moves the bottle to another of the caller's labels,
 * and its tastings and tournament entries go with it.
 */
export async function patchBottleRow(ownerId: number, bottleId: number, raw: unknown): Promise<PatchOutcome> {
  if (!Number.isInteger(bottleId) || bottleId <= 0) return failure("gone", "That bottle is gone.");
  // Two things the phone's request does not take: a store named instead of picked, and which of the label's names the bottle shows.
  const body = isRecord(raw) ? { ...raw } : raw;
  let named: string | undefined;
  let namedVintage: string | undefined;
  let moveLiquid = false;
  let version: number | null | undefined;
  let life: z.infer<typeof lifeSchema> = {};
  if (isRecord(body)) {
    const taken: Record<string, unknown> = {};
    for (const key of ["status", "isOpen", "dateKilled", "isFavorite"]) {
      if (key in body) {
        taken[key] = body[key];
        delete body[key];
      }
    }
    const parsedLife = lifeSchema.safeParse(taken);
    if (!parsedLife.success) {
      const issue = parsedLife.error.issues[0]!;
      return invalidField(String(issue.path[0] ?? "status"), issue.message);
    }
    life = parsedLife.data;
    const store = takeName(body, "storeName", "storeId");
    if (store.failure) return store.failure;
    named = store.name;
    // Marking the bottle a single barrel or private selection can take the label's proof and age with it (see below).
    moveLiquid = body.moveLiquidFromLabel === true && (body.isSingleBarrel === true || body.isSingleBarrelPick === true);
    delete body.moveLiquidFromLabel;
    const vintageName = takeName(body, "releaseName", "releaseId");
    if (vintageName.failure) return vintageName.failure;
    namedVintage = vintageName.name;
    if ("expressionNameId" in body) {
      const parsedVersion = posInt.nullable().safeParse(body.expressionNameId);
      if (!parsedVersion.success) return invalidField("expressionNameId", "Choose one of this label's names.");
      version = parsedVersion.data;
      delete body.expressionNameId;
    }
  }
  let source: "entered" | "derived" | undefined;
  if (isRecord(body) && ["ageYears", "ageMonths", "ageDays", "ageStatement"].some((key) => key in body)) {
    const [current] = await db
      .select({ ageYears: bottles.ageYears, ageMonths: bottles.ageMonths, ageDays: bottles.ageDays, ageStatement: bottles.ageStatement, ageYearsSource: bottles.ageYearsSource, group: categories.fieldGroup })
      .from(bottles)
      .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
      .innerJoin(categories, eq(categories.id, expressions.categoryId))
      .where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId)))
      .limit(1);
    if (current) {
      const { ageYearsSource, ...more } = derivedAge(current, { ...body }, current.group === "whiskey");
      Object.assign(body, more);
      source = ageYearsSource as typeof source;
    }
  }
  const made: { store?: number; vintage?: number } = {};
  /** The label's values that move to this bottle, and the label they leave. Only for the label's one and only bottle. */
  let moved: { labelId: number; values: Record<string, string> } | null = null;
  try {
    if (moveLiquid && isRecord(body)) {
      const [own] = await db
        .select({ labelId: bottles.expressionId, releaseId: bottles.releaseId, proof: bottles.proof, ageYears: bottles.ageYears, ageMonths: bottles.ageMonths, ageDays: bottles.ageDays, ageStatement: bottles.ageStatement, tequilaClass: bottles.tequilaClass, brandyGrade: bottles.brandyGrade })
        .from(bottles)
        .where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId)))
        .limit(1);
      if (own && (await db.$count(bottles, and(eq(bottles.expressionId, own.labelId), eq(bottles.ownerId, ownerId)))) === 1) {
        const [label] = await db
          .select({ proof: expressions.proof, ageYears: expressions.ageYears, ageMonths: expressions.ageMonths, ageDays: expressions.ageDays, ageStatement: expressions.ageStatement, tequilaClass: expressions.tequilaClass, brandyGrade: expressions.brandyGrade })
          .from(expressions)
          .where(and(eq(expressions.id, own.labelId), eq(expressions.ownerId, ownerId)))
          .limit(1);
        // A field the bottle already has, or that its vintage gives it, stays as it is: the move would change what the row shows.
        const [vintage] = own.releaseId === null ? [] : await db.select({ proof: expressionReleases.proof, ageYears: expressionReleases.ageYears, ageMonths: expressionReleases.ageMonths, ageDays: expressionReleases.ageDays, ageStatement: expressionReleases.ageStatement }).from(expressionReleases).where(eq(expressionReleases.id, own.releaseId)).limit(1);
        const has = (v: unknown) => v !== null && v !== undefined && String(v) !== "";
        const values: Record<string, string> = {};
        for (const [field, value] of Object.entries(label ?? {})) {
          const taken = has((own as Record<string, unknown>)[field]) || has((vintage as Record<string, unknown> | undefined)?.[field]);
          if (has(value) && !taken && !(field in body)) {
            values[field] = String(value);
            body[field] = String(value);
          }
        }
        if (Object.keys(values).length > 0) moved = { labelId: own.labelId, values };
      }
    }
    // A vintage named in the cell is made for the bottle's label (the one it is moving to, if it is moving), or found.
    if (namedVintage !== undefined && isRecord(body)) {
      const labelId = typeof body.expressionId === "number" ? body.expressionId : ((await db.select({ id: bottles.expressionId }).from(bottles).where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId))).limit(1))[0]?.id ?? null);
      if (labelId === null) return failure("gone", "That bottle is gone.");
      // A label the bottle is moving to is checked to be the caller's before anything is made on it.
      if ((await db.$count(expressions, and(eq(expressions.id, labelId), eq(expressions.ownerId, ownerId)))) === 0) return invalidField("expressionId", "Choose one of your labels.");
      const vintage = await db.transaction((tx) => ensureVintage(tx, ownerId, labelId, namedVintage!));
      body.releaseId = vintage.id;
      if (vintage.created) made.vintage = vintage.id;
    }
    if (named !== undefined && isRecord(body)) {
      const store = await db.transaction((tx) => ensureStore(tx, ownerId, named!));
      body.storeId = store.id;
      if (store.created) made.store = store.id;
    }
    // A request that only names a label version has nothing else for the phone's schema to check.
    const onlyVersion = isRecord(body) && Object.keys(body).length === 0 && (version !== undefined || Object.keys(life).length > 0);
    const parsed = onlyVersion ? { success: true as const, data: {} as z.infer<typeof bottlePatchSchema> } : bottlePatchSchema.safeParse(body);
    if (!parsed.success) return await undo(made, invalidFrom(parsed.error.issues));
    const { fillPct, dateOpened, ifOpenedCleared, ...columns } = parsed.data;
    const { status, isOpen, ...own } = life;
    const outcome = await updateBottle(bottleId, ownerId, {
      fillPct, dateOpened, ifOpenedCleared, fromBulkEditor: true,
      ...(status !== undefined ? { status } : {}),
      ...(isOpen !== undefined ? { isOpen } : {}),
      columns: { ...columns, ...own, ...(version !== undefined ? { expressionNameId: version } : {}), ...(source !== undefined ? { ageYearsSource: source } : {}) },
    });
    if (!outcome) return await undo(made, failure("gone", "That bottle is gone."));
    if (!outcome.ok) {
      return await undo(made, failure("invalid", outcome.message, outcome.field ? { [outcome.field]: outcome.message } : outcome.code === "opened_cleared" ? { dateOpened: outcome.message } : {}));
    }
    // The values now on the bottle are cleared from the label, which no longer has them as its defaults.
    if (moved) {
      await db.update(expressions).set(Object.fromEntries(Object.keys(moved.values).map((field) => [field, null]))).where(and(eq(expressions.id, moved.labelId), eq(expressions.ownerId, ownerId)));
      return { ok: true, moved: moved.values };
    }
    return { ok: true };
  } catch (error: unknown) {
    await undo(made, null);
    throw error;
  }
}

/** A failed patch gives back the store or cooperage it made for itself, then returns its failure. */
async function undo<T extends RowFailure | null>(made: { store?: number; cooperage?: number; vintage?: number }, outcome: T): Promise<T> {
  if (made.store !== undefined || made.cooperage !== undefined || made.vintage !== undefined) await db.transaction((tx) => takeBack(tx, made));
  return outcome;
}

/**
 * Changes a label: only the facts sent. This is the one request that changes a label shared by several bottles, and
 * it is how a label is renamed or moved to another brand. A name that another of the caller's labels already has is
 * `name_taken`, carrying that label, and nothing is saved. Changing the category never clears stored facts: the
 * facts the new category does not use are simply left as they were.
 */
export async function patchLabelRow(ownerId: number, labelId: number, raw: unknown): Promise<PatchOutcome> {
  if (!Number.isInteger(labelId) || labelId <= 0) return failure("gone", "That label is gone.");
  const body = isRecord(raw) ? { ...raw } : raw;
  let named: string | undefined;
  if (isRecord(body)) {
    const cooperage = takeName(body, "cooperageName", "cooperageId");
    if (cooperage.failure) return cooperage.failure;
    named = cooperage.name;
  }
  // The label's vintages: JSON rows as the form sends them, written with the label.
  let releases: ReleaseInput[] | undefined;
  if (isRecord(body) && "releases" in body) {
    const parsedReleases = parseReleaseRows(String(body.releases ?? "[]"));
    delete body.releases;
    if (parsedReleases.error) return invalidField("releases", parsedReleases.error);
    releases = parsedReleases.releases;
  }
  const made: { cooperage?: number } = {};
  if (isRecord(body) && ["ageYears", "ageMonths", "ageDays", "ageStatement"].some((key) => key in body)) {
    const [current] = await db
      .select({ ageYears: expressions.ageYears, ageMonths: expressions.ageMonths, ageDays: expressions.ageDays, ageStatement: expressions.ageStatement, ageYearsSource: expressions.ageYearsSource, group: categories.fieldGroup })
      .from(expressions)
      .innerJoin(categories, eq(categories.id, expressions.categoryId))
      .where(and(eq(expressions.id, labelId), eq(expressions.ownerId, ownerId)))
      .limit(1);
    if (current) Object.assign(body, derivedAge(current, { ...body }, current.group === "whiskey"));
  }
  if (named !== undefined && isRecord(body)) {
    const cooperage = await db.transaction((tx) => ensureCooperage(tx, ownerId, named!));
    body.cooperageId = cooperage.id;
    if (cooperage.created) made.cooperage = cooperage.id;
  }
  try {
    return await patchLabelWith(ownerId, labelId, body, made, releases);
  } catch (error: unknown) {
    await undo(made, null);
    throw error;
  }
}

async function patchLabelWith(ownerId: number, labelId: number, body: unknown, made: { cooperage?: number }, releases?: ReleaseInput[]): Promise<PatchOutcome> {
  // A request that only changes the releases has nothing else for the facts' schema to check.
  const onlyReleases = isRecord(body) && Object.keys(body).length === 0 && releases !== undefined;
  const parsed = onlyReleases ? { success: true as const, data: {} as z.infer<typeof bulkLabelPatchBody> } : bulkLabelPatchBody.safeParse(body);
  if (!parsed.success) return undo(made, invalidFrom(parsed.error.issues));
  const { brand, distilleries, mashbills, finishes, ingredients, otherNames, ...facts } = parsed.data;
  const outcome = await patchLabel(ownerId, labelId, {
    facts,
    ...(brand !== undefined ? { brand } : {}),
    ...(distilleries && mashbills && finishes ? { links: { distilleries, mashbills, finishes, ingredients } } : {}),
    ...(ingredients !== undefined ? { ingredients } : {}),
    ...(otherNames !== undefined ? { otherNames } : {}),
    ...(releases !== undefined ? { releases } : {}),
  });
  if (outcome.ok) return { ok: true };
  if (outcome.kind === "gone") return undo(made, failure("gone", "That label is gone."));
  if (outcome.kind === "invalid") return undo(made, invalidField(outcome.field, outcome.message));
  return undo(made, { ...failure("name_taken", `You already have ${outcome.existing.title}.`, { name: "Already taken." }), existing: outcome.existing });
}

// ---------------------------------------------------------------------------
// A vintage's own proof and age
// ---------------------------------------------------------------------------

/** What a vintage cell can set: the proof and the age, as strings, a blank clearing it. */
const VINTAGE_KEYS = ["proof", "ageYears", "ageMonths", "ageDays", "ageStatement"] as const;

/**
 * Changes one vintage's own proof and age: what a bottle on it shows when it has none of its own. Only these five
 * fields can be sent (a vintage is renamed on its label's page). A vintage that is not the caller's is gone.
 */
export async function patchVintageRow(ownerId: number, releaseId: number, raw: unknown): Promise<PatchOutcome> {
  if (!isRecord(raw)) return failure("invalid", "Nothing to change.");
  const unknown = Object.keys(raw).filter((key) => !(VINTAGE_KEYS as ReadonlyArray<string>).includes(key));
  if (unknown.length > 0) return invalidField(unknown[0]!, "A vintage's name is changed on its label's page.");
  const release = await releaseById(releaseId, ownerId);
  if (!release) return failure("gone", "That vintage is gone.");
  const fields = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, value == null ? "" : String(value)]));
  const saved = await saveRelease(ownerId, release.expressionId, releaseId, fields);
  if (saved.ok) return { ok: true };
  if (saved.status === 404) return failure("gone", saved.message);
  const field = Object.keys(fields)[0] ?? "proof";
  return invalidField(field, saved.message);
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

/**
 * What deleting these rows would take with them, for the confirmation: how many of the labels are the caller's, how
 * many bottles are on those labels, and how many of the other chosen bottles are the caller's. A bottle that is on
 * one of the chosen labels is counted once, with its label. Someone else's id counts for nothing.
 */
export async function deleteImpact(ownerId: number, input: { labelIds: number[]; bottleIds: number[] }) {
  const unique = (ids: number[]) => [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  const labelIds = unique(input.labelIds);
  const bottleIds = unique(input.bottleIds);

  const ownedLabels = labelIds.length
    ? (await db.select({ id: expressions.id }).from(expressions).where(and(eq(expressions.ownerId, ownerId), inArray(expressions.id, labelIds)))).map((r) => r.id)
    : [];
  const bottlesOnLabels = ownedLabels.length
    ? await db.$count(bottles, and(eq(bottles.ownerId, ownerId), inArray(bottles.expressionId, ownedLabels)))
    : 0;
  const chosen = bottleIds.length
    ? await db.select({ expressionId: bottles.expressionId }).from(bottles).where(and(eq(bottles.ownerId, ownerId), inArray(bottles.id, bottleIds)))
    : [];
  const onChosenLabels = new Set(ownedLabels);
  return {
    labels: ownedLabels.length,
    bottlesOnLabels,
    bottles: chosen.filter((b) => !onChosenLabels.has(b.expressionId)).length,
  };
}

/**
 * What deleting did. A label goes with every bottle on it (all statuses, not only the ones on the shelf), a bottle on its
 * own leaves its label. Each label and each bottle is deleted on its own, so one that cannot be (something still holds
 * it) is reported and the rest still go.
 */
export type DeleteOutcome = {
  deletedLabels: number;
  /** Every bottle removed: those that went with a label, and those deleted alone. */
  deletedBottles: number;
  failed: Array<{ kind: "label" | "bottle"; id: number; error: string }>;
  deletedLabelIds: number[];
  deletedBottleIds: number[];
};

/**
 * Deletes rows, in the signed-in account only. Photos on disk are removed once the rows are gone from the database, so
 * a row that fails to delete keeps its photos. Another account's id is "gone", and nothing of it is touched.
 */
export async function deleteRows(ownerId: number, input: { labelIds: number[]; bottleIds: number[] }): Promise<DeleteOutcome> {
  const unique = (ids: number[]) => [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  const labelIds = unique(input.labelIds);
  const outcome: DeleteOutcome = { deletedLabels: 0, deletedBottles: 0, failed: [], deletedLabelIds: [], deletedBottleIds: [] };

  const owned = labelIds.length ? new Set((await db.select({ id: expressions.id }).from(expressions).where(and(eq(expressions.ownerId, ownerId), inArray(expressions.id, labelIds)))).map((r) => r.id)) : new Set<number>();
  for (const id of labelIds) if (!owned.has(id)) outcome.failed.push({ kind: "label", id, error: "That label is gone." });

  // A label with its bottles. The bottles must go first: a label still holding one cannot be deleted.
  const wentWithLabel = new Set<number>();
  for (const id of owned) {
    try {
      const onLabel = await db.select({ id: bottles.id }).from(bottles).where(and(eq(bottles.expressionId, id), eq(bottles.ownerId, ownerId)));
      const bottleIds = onLabel.map((b) => b.id);
      const images = bottleIds.length ? await db.select({ filePath: bottleImages.filePath, thumbPath: bottleImages.thumbPath }).from(bottleImages).where(inArray(bottleImages.bottleId, bottleIds)) : [];
      const colaFiles = await colaFilesForExpression(id);
      const releasePhotos = await releasePhotosOfLabel(id);
      const gone = await db.transaction(async (tx) => {
        // The gallery's rows cascade with the label; its files, the hero's included, do not. Listed under the label's row lock,
        // so a photo added meanwhile is listed or finds the label gone.
        const galleryFiles = await lockedLabelPhotoFiles(tx, ownerId, id);
        const removedBottles = await tx.delete(bottles).where(and(eq(bottles.expressionId, id), eq(bottles.ownerId, ownerId))).returning({ id: bottles.id });
        const removedLabels = await tx.delete(expressions).where(and(eq(expressions.id, id), eq(expressions.ownerId, ownerId))).returning({ id: expressions.id });
        return { removedBottles, label: removedLabels[0], galleryFiles };
      });
      if (!gone.label) {
        outcome.failed.push({ kind: "label", id, error: "That label is gone." });
        continue;
      }
      outcome.deletedLabels += 1;
      outcome.deletedLabelIds.push(id);
      outcome.deletedBottles += gone.removedBottles.length;
      for (const { id: bottleId } of gone.removedBottles) {
        outcome.deletedBottleIds.push(bottleId);
        wentWithLabel.add(bottleId);
      }
      await Promise.all([
        ...images.map((image) => deleteStoredImage(image.filePath, image.thumbPath)),
        ...gone.galleryFiles.map((file) => deleteStoredImage(file.filePath, file.thumbPath)),
        deleteColaFiles(colaFiles),
        deleteStoredPhotos(releasePhotos),
      ]);
    } catch (error: unknown) {
      const shaped = mapDbError(error, { singular: "Label" });
      outcome.failed.push({ kind: "label", id, error: shaped.ok ? "Could not delete this label." : shaped.error });
    }
  }

  // Bottles on their own. One that sat on a label deleted above went with it, and is not counted twice or called gone.
  for (const id of unique(input.bottleIds)) {
    if (wentWithLabel.has(id)) continue;
    try {
      const [row] = await db.select({ expressionId: bottles.expressionId }).from(bottles).where(and(eq(bottles.id, id), eq(bottles.ownerId, ownerId))).limit(1);
      if (!row) {
        outcome.failed.push({ kind: "bottle", id, error: "That bottle is gone." });
        continue;
      }
      const images = await db.select({ filePath: bottleImages.filePath, thumbPath: bottleImages.thumbPath }).from(bottleImages).where(eq(bottleImages.bottleId, id));
      const removed = await db.delete(bottles).where(and(eq(bottles.id, id), eq(bottles.ownerId, ownerId))).returning({ id: bottles.id });
      if (removed.length === 0) {
        outcome.failed.push({ kind: "bottle", id, error: "That bottle is gone." });
        continue;
      }
      outcome.deletedBottles += 1;
      outcome.deletedBottleIds.push(id);
      await Promise.all(images.map((image) => deleteStoredImage(image.filePath, image.thumbPath)));
    } catch (error: unknown) {
      const shaped = mapDbError(error, { singular: "Bottle" });
      outcome.failed.push({ kind: "bottle", id, error: shaped.ok ? "Could not delete this bottle." : shaped.error });
    }
  }
  return outcome;
}
