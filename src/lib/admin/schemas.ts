/**
 * Zod schemas for the taxonomy forms. Every mutation is validated with these
 * on the server regardless of what the client checked (SPEC: Conventions).
 *
 * Input is always FormData, so every field arrives as a string. The schemas
 * own the string -> null / number / boolean conversion; nothing downstream
 * should be parsing form values by hand.
 */
import { z } from "zod";
import { DISTILLERY_DISCLOSURES, FIELD_GROUPS, FINISH_TYPES, INGREDIENT_KINDS, SCOTCH_REGIONS } from "@/db/schema";
import { FAMILIES } from "@/lib/expressions/ingredient-rules";
import { normalizeGrainName } from "@/lib/mashbills";
import { parseChoice } from "@/lib/mashbill-styles/catalog";

const trimmed = z.string().trim();

/**
 * Forms send every key, but the inline "create new" path sends only a name.
 * Treating an absent optional field as blank lets one schema serve both.
 */
const blankIfAbsent = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === undefined || value === null ? "" : value), schema);

const requiredText = (max = 160) =>
  trimmed.min(1, "Required.").max(max, `Keep this under ${max} characters.`);

const optionalText = (max = 2000) =>
  blankIfAbsent(trimmed.max(max, `Keep this under ${max} characters.`).transform((v) => (v === "" ? null : v)));

/** Slug is optional on input: blank means "generate it from the name". */
const optionalSlug = blankIfAbsent(
  trimmed
    .max(80)
    .refine((v) => v === "" || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v), "Lowercase letters, numbers and hyphens only.")
    .transform((v) => (v === "" ? null : v)),
);

const optionalUrl = blankIfAbsent(
  trimmed
    .max(500)
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || /^https?:\/\//i.test(v), "Must start with http:// or https://"),
);

/** A nullable foreign key from a <select>/combobox that submits "" for none. */
const optionalRef = blankIfAbsent(
  z.union([z.literal(""), z.coerce.number().int().positive()]).transform((v) => (v === "" ? null : v)),
);

const optionalYear = blankIfAbsent(
  z
    .union([z.literal(""), z.coerce.number().int().min(1600, "That is too early.").max(2200, "That is too late.")])
    .transform((v) => (v === "" ? null : v)),
);

const optionalSortOrder = blankIfAbsent(
  z.union([z.literal(""), z.coerce.number().int().min(0).max(9999)]).transform((v) => (v === "" ? 0 : v)),
);

/** Unchecked boxes are simply absent from FormData, which means false. */
const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

const hexColor = blankIfAbsent(
  trimmed
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || /^#[0-9a-fA-F]{6}$/.test(v), "Use a hex colour like #b5651d."),
);

/** City, state and country, as every location form asks for them. */
const placeFields = {
  city: optionalText(80),
  state: optionalText(40),
  country: optionalText(80),
};

export const categorySchema = z.object({
  name: requiredText(80),
  slug: optionalSlug,
  parentId: optionalRef,
  fieldGroup: z.enum(FIELD_GROUPS),
  sortOrder: optionalSortOrder,
});

export const companySchema = z.object({
  name: requiredText(120),
  slug: optionalSlug,
  parentId: optionalRef,
  ...placeFields,
  website: optionalUrl,
  notes: optionalText(),
});

export const brandSchema = z.object({
  name: requiredText(120),
  slug: optionalSlug,
  companyId: optionalRef,
  isNdp: checkbox,
  notes: optionalText(),
});

export const distillerySchema = z.object({
  name: requiredText(120),
  slug: optionalSlug,
  companyId: optionalRef,
  ...placeFields,
  country: optionalText(80),
  region: blankIfAbsent(z.enum(["", ...SCOTCH_REGIONS]).transform((v) => (v === "" ? null : v))),
  dspNumber: optionalText(40),
  nomNumber: optionalText(40),
  founded: optionalYear,
  isDefunct: checkbox,
  // Absent means named, so the inline "create new" path (a name and nothing else) still works.
  disclosure: blankIfAbsent(z.enum(["", ...DISTILLERY_DISCLOSURES]).transform((v) => (v === "" ? "named" : v))),
  notes: optionalText(),
  // One older name per line (see lib/other-names). Absent leaves them as they are.
  otherNames: z.string().max(4000, "Keep this under 4000 characters.").optional(),
});

/** One row of the grain editor, as it arrives in the hidden JSON field. */
const grainRow = z.object({
  // "corn" is saved as Corn; see normalizeGrainName.
  grain: z.string().trim().min(1, "Name the grain.").max(60).transform(normalizeGrainName),
  percent: z.coerce.number().gt(0, "More than 0%.").max(100, "100% at the most."),
});

export const mashbillSchema = z
  .object({
    isSecret: checkbox,
    isGeneric: checkbox,
    isPartial: checkbox,
    // The reference name of a secret mashbill or the style of a generic one; ignored otherwise.
    name: optionalText(120),
    notes: optionalText(),
    // "family" or "family/style". Blank is Automatic (null); absent is undefined, which keeps a stored pick on edit.
    styleChoice: z
      .string()
      .trim()
      .nullish()
      .transform((raw, ctx) => {
        if (raw === undefined || raw === null) return undefined;
        const choice = parseChoice(raw);
        if (choice === undefined) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Choose a style from the list." });
          return z.NEVER;
        }
        return choice;
      }),
    // The editor serialises its rows into one hidden field.
    grains: z
      .string()
      .default("[]")
      .transform((raw, ctx) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw === "" ? "[]" : raw);
        } catch {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Could not read the grains." });
          return z.NEVER;
        }
        const rows = z.array(grainRow).safeParse(parsed);
        if (!rows.success) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: rows.error.issues[0]?.message ?? "Check the grains.",
          });
          return z.NEVER;
        }
        return rows.data;
      }),
  })
  .superRefine((value, ctx) => {
    // The transform bails with z.NEVER when the field is not parseable JSON
    // or not a list of grains, and superRefine still runs — so without this
    // guard a malformed field throws a TypeError instead of failing cleanly.
    if (!Array.isArray(value.grains)) return;

    if (value.isSecret && value.isGeneric) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["isGeneric"],
        message: "A mashbill is a secret recipe or a generic style, not both.",
      });
      return;
    }
    if (value.isSecret && value.name === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Give a secret mashbill a reference name, such as Buffalo Trace Wheated.",
      });
    }
    // A style has no recipe, so the name is all there is. Any grains the
    // form still carried are dropped on save.
    if (value.isGeneric) {
      if (value.name === null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["name"], message: "Name the style, such as High Rye." });
      }
      return;
    }
    // A mashbill is presented as its recipe, so a public one needs one. A
    // secret one can be just its reference name until a recipe is inferred.
    if (!value.isSecret && value.grains.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["grains"], message: "Add at least one ingredient." });
      return;
    }

    const seen = new Set<string>();
    for (const row of value.grains) {
      const key = row.grain.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["grains"],
          message: `${row.grain} is in there twice. Combine them into one row.`,
        });
        return;
      }
      seen.add(key);
    }

    // A secret mashbill may have no inferred recipe yet. Anything else has to
    // add up, with the same slack the database trigger allows for rounded
    // published bills.
    if (value.grains.length === 0) return;
    const total = value.grains.reduce((sum, row) => sum + row.percent, 0);
    if (total > 101 || (!value.isPartial && total < 99)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["grains"],
        message: value.isPartial ? `The disclosed grains exceed 100% (${Number(total.toFixed(2))}%).` : `The grains add up to ${Number(total.toFixed(2))}%, not 100%.`,
      });
    }
  });

export const finishSchema = z.object({
  name: requiredText(120),
  slug: optionalSlug,
  finishType: z.enum(FINISH_TYPES),
  notes: optionalText(),
});

export const cooperageSchema = z.object({
  name: requiredText(120),
  slug: optionalSlug,
  ...placeFields,
  notes: optionalText(),
});

export const ingredientSchema = z
  .object({
    name: requiredText(120),
    kind: z.enum(INGREDIENT_KINDS, { message: "Choose a kind." }),
    family: blankIfAbsent(trimmed),
  })
  .superRefine((value, ctx) => {
    if (value.kind === "distillate" && !(FAMILIES as readonly string[]).includes(value.family)) {
      ctx.addIssue({ code: "custom", path: ["family"], message: "Choose a family." });
    }
  })
  // Family only means something for a distillate; anything sent with another kind is discarded.
  .transform((value) => ({ name: value.name, kind: value.kind, family: value.kind === "distillate" ? value.family : null }));

export const storeSchema = z.object({
  name: requiredText(120),
  slug: optionalSlug,
  ...placeFields,
  isOnline: checkbox,
  url: optionalUrl,
  notes: optionalText(),
});

export const tagSchema = z.object({
  name: requiredText(60),
  slug: optionalSlug,
  color: hexColor,
});

/** Inline "create new" from a picker: a name is all we ask for. */
export const quickCreateSchema = z.object({
  name: requiredText(120),
});

export type CategoryInput = z.infer<typeof categorySchema>;
export type MashbillInput = z.infer<typeof mashbillSchema>;
