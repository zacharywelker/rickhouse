"use server";

import type { Route } from "next";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { AdminRuleError } from "@/lib/admin/errors";
import { movedTo } from "@/lib/admin/edit-redirect";
import { inferFinishType } from "@/lib/admin/finish-type";
import { isPinnable } from "@/lib/map/pinnable";
import { getMapSettings } from "@/lib/map/settings";
import { normalizeCountry, normalizeLocation, type Location } from "@/lib/places";
import { currentLocation } from "@/lib/map/current-place";
import { reverseGeocodePlace } from "@/lib/geocode";
import { env } from "@/lib/env";
import { placeFromAddress } from "@/lib/map-link/address";
import { proposeMapImport, type ImportFields, type ImportDetails } from "@/lib/map-link/merge";
import { issueImportPreview, readImportPreview } from "@/lib/map-link/preview-token";
import { resolveMapLink } from "@/lib/map-link/resolve";
import { REFERENCE_OPTION_LOADERS, RESOURCES, isResourceKey } from "@/lib/admin/registry";
import { quickCreateSchema } from "@/lib/admin/schemas";
import {
  REFERENCE_RESOURCES,
  type ActionResult,
  DETAILED_RESOURCES,
  type DetailedResource,
  type Option,
  type QuickCreateResult,
  type ResourceFormSpec,
  type ReferenceResource,
} from "@/lib/admin/types";

/** Categories are one tree shared by every account, so only admins change it. */
const SHARED_ONLY_ADMIN_EDITS = "Categories are shared by everyone here, so only an admin can change them.";

function unknownResource(key: string): ActionResult {
  console.warn("[rickhouse] rejected admin action for unknown resource", key);
  return { ok: false, error: "That is not something this app manages." };
}

const mapImportInput = z.object({
  name: z.string().max(300), city: z.string().max(300), state: z.string().max(300), country: z.string().max(300),
});

export async function previewMapLinkAction(
  resource: string, id: number | null, linkForm: FormData, current: ImportFields, online = false,
): Promise<{ ok: true; details: ImportDetails; preview: { token: string; place: Location; map: { tileUrl: string | null; attribution: string } } | null } |
  { ok: false; error: string }> {
  const user = await requireSession();
  if (!isPinnable(resource)) return { ok: false, error: "This form cannot import a maps link." };
  // Use a form body for the pasted link so Next's dev action logger does not print it as a string argument.
  const input = linkForm instanceof FormData ? linkForm.get("mapsLink") : null;
  const snapshot = mapImportInput.safeParse(current);
  if (!snapshot.success || typeof input !== "string" || input.length > 4096) {
    return { ok: false, error: "Check the maps link and try again." };
  }
  if (id !== null && (!Number.isSafeInteger(id) || id < 1 || !await currentLocation(resource, id, user.id))) {
    return { ok: false, error: "That item could not be found." };
  }

  const result = await resolveMapLink(input);
  if (!result.ok) return { ok: false, error: result.message };
  const isOnline = resource === "stores" && online === true;
  const { name, address, pin } = result.details;
  const location = isOnline ? null : address ? placeFromAddress(address) : pin ? await reverseGeocodePlace(pin) : null;
  const details = { name, place: location ?? normalizeLocation({}), pin: isOnline ? null : pin };
  const proposal = proposeMapImport(snapshot.data, details, { online: isOnline });
  const place = normalizeLocation(proposal.values);
  const { tileUrl, attribution } = getMapSettings();
  return {
    ok: true, details,
    preview: proposal.pin ? {
      token: issueImportPreview({ ownerId: user.id, resource, id, place, pin: proposal.pin }, env().SESSION_SECRET),
      place, map: { tileUrl, attribution },
    } : null,
  };
}

/**
 * One action behind every taxonomy form. The resource key is checked against
 * the registry before anything touches the database, so a tampered form
 * cannot reach a table the admin section does not expose.
 */
export async function saveResourceAction(
  key: string,
  id: number | null,
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSession();
  if (!isResourceKey(key)) return unknownResource(key);
  if (key === "categories" && user.role !== "admin") return { ok: false, error: SHARED_ONLY_ADMIN_EDITS };

  const config = RESOURCES[key];
  const raw = Object.fromEntries(formData.entries());

  try {
    const submittedPreview = raw.mapImportPreview;
    delete raw.mapImportPreview;
    const imported = typeof submittedPreview === "string" && isPinnable(key)
      ? readImportPreview(submittedPreview, { ownerId: user.id, resource: key, id }, env().SESSION_SECRET)
      : null;
    if (submittedPreview !== undefined && !imported) {
      return { ok: false, error: "Import this link again or remove its pin before saving." };
    }
    const outcome = await config.save(raw, id, user.id, imported ?? undefined);
    if (!outcome.ok) {
      return { ok: false, error: outcome.error, ...(outcome.fieldErrors ? { fieldErrors: outcome.fieldErrors } : {}) };
    }
    revalidatePath(`/admin/${key}`);
    revalidatePath("/");
    // A new or changed place with a city gets a pin, looked up after the response so the save is never slowed or failed by it.
    if (outcome.pin && isPinnable(key) && getMapSettings().geocoding) {
      const { id: rowId, pin } = outcome;
      after(async () => {
        // Imported here, not at the top: it reaches the database, and most actions never need it.
        const { pinRow } = await import("@/lib/map/pin");
        await pinRow(key, rowId, user.id, pin);
      });
    }
    return {
      ok: true,
      message: id === null ? `${config.singular} created.` : `${config.singular} saved.`,
      createdId: outcome.id,
    };
  } catch (error: unknown) {
    if (error instanceof AdminRuleError) return { ok: false, error: error.message };
    return mapDbError(error, { singular: config.singular });
  }
}

/**
 * "Pin N places": the next batch of the account's rows that have a city and no pin. The page calls it again, carrying the ids that
 * could not be found, until nothing is waiting, so a place that never resolves is not tried over and over.
 */
export async function pinMissingAction(
  resource: string,
  skipIds: number[],
): Promise<{ ok: true; pinned: number; missed: number[]; remaining: number } | { ok: false; error: string }> {
  const user = await requireSession();
  if (!isPinnable(resource)) return { ok: false, error: "That cannot be pinned on a map." };
  if (!getMapSettings().geocoding) return { ok: false, error: "Place lookups are switched off on this install." };
  // Refused, not cut: a truncated list would send the cut ids back to the geocoder on the next call.
  if (skipIds.length > 1000) return { ok: false, error: "Too many places could not be found in one run. Fix their cities and try again." };
  const skip = skipIds.filter((id) => Number.isSafeInteger(id) && id > 0);
  const { pinMissingBatch } = await import("@/lib/map/pin-missing");
  return { ok: true, ...(await pinMissingBatch(resource, user.id, skip)) };
}

export async function saveEntityEditAction(
  resource: string,
  id: number,
  prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSession();
  if (!isResourceKey(resource)) return unknownResource(resource);
  if (resource === "categories" && user.role !== "admin") return { ok: false, error: SHARED_ONLY_ADMIN_EDITS };

  const before = (await RESOURCES[resource].list(user.id)).find((row) => row.id === id);
  if (!before) return { ok: false, error: "That item could not be found." };

  const result = await saveResourceAction(resource, id, prev, formData);
  if (!result.ok) return result;

  const after = (await RESOURCES[resource].list(user.id)).find((row) => row.id === id);
  const target = after ? movedTo(resource, before, after) : null;
  if (target) redirect(target as Route);
  return result;
}

export async function deleteResourceAction(key: string, id: number): Promise<ActionResult> {
  const user = await requireSession();
  if (!isResourceKey(key)) return unknownResource(key);
  if (key === "categories" && user.role !== "admin") return { ok: false, error: SHARED_ONLY_ADMIN_EDITS };

  const config = RESOURCES[key];
  try {
    await config.remove(id, user.id);
    revalidatePath(`/admin/${key}`);
    revalidatePath("/");
    return { ok: true, message: `${config.singular} deleted.` };
  } catch (error: unknown) {
    if (error instanceof AdminRuleError) return { ok: false, error: error.message };
    return mapDbError(error, { singular: config.singular });
  }
}

/**
 * Defaults for rows created inline from a picker. Everything else on these
 * tables is nullable or has a database default, so a name is genuinely all we
 * need — the point is not to interrupt what you were doing.
 */
const QUICK_CREATE_DEFAULTS: Record<ReferenceResource, Record<string, string>> = {
  categories: { fieldGroup: "other" },
  companies: {},
  brands: {},
  distilleries: { country: "USA" },
  finishes: { finishType: "other" },
  cooperages: {},
  stores: {},
  tags: {},
};

function isReferenceResource(value: string): value is ReferenceResource {
  return (REFERENCE_RESOURCES as readonly string[]).includes(value);
}

/** Creates a lookup row from just a name, without leaving the form you are on. */
export async function quickCreateAction(resource: string, name: string, defaultCompanyId?: number, country?: string): Promise<QuickCreateResult> {
  const user = await requireSession();
  if (!isReferenceResource(resource)) return { ok: false, error: "That is not something this app manages." };
  if (resource === "categories" && user.role !== "admin") return { ok: false, error: SHARED_ONLY_ADMIN_EDITS };

  const parsed = quickCreateSchema.safeParse({ name });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "That name will not work." };
  }

  const config = RESOURCES[resource];
  try {
    const defaults = { ...QUICK_CREATE_DEFAULTS[resource] };
    if (resource === "finishes") {
      defaults.finishType = inferFinishType(parsed.data.name) ?? "other";
    }
    // A distillery made from just a name takes the country its spirit is made in, when the picker knows it.
    if (resource === "distilleries" && country !== undefined && country.trim() !== "") defaults.country = normalizeCountry(country);
    if (resource === "distilleries" && defaultCompanyId !== undefined) {
      const { companyId } = await config.optionsFor(user.id);
      if (!companyId?.some((option) => option.value === defaultCompanyId)) {
        return { ok: false, error: "Choose a company from your collection." };
      }
      defaults.companyId = String(defaultCompanyId);
    }
    const outcome = await config.save({ name: parsed.data.name, ...defaults }, null, user.id);
    if (!outcome.ok) return { ok: false, error: outcome.error };
    revalidatePath(`/admin/${resource}`);
    return { ok: true, option: { value: outcome.id, label: parsed.data.name } };
  } catch (error: unknown) {
    const mapped = mapDbError(error, { singular: config.singular });
    return { ok: false, error: mapped.ok ? "Could not create that." : mapped.error };
  }
}

function isDetailedResource(value: string): value is DetailedResource {
  return (DETAILED_RESOURCES as readonly string[]).includes(value);
}

/** What the full form of a company, brand, distillery or mashbill needs, for a dialog opened from a picker. */
export async function resourceFormSpecAction(resource: string, id?: number): Promise<ResourceFormSpec> {
  const user = await requireSession();
  if (!isDetailedResource(resource)) return { ok: false, error: "That is not something this app manages." };
  const config = RESOURCES[resource];
  const [options, rows] = await Promise.all([config.optionsFor(user.id), id === undefined ? Promise.resolve([]) : config.list(user.id)]);
  const row = id === undefined ? undefined : rows.find((item) => item.id === id);
  if (id !== undefined && !row) return { ok: false, error: "That item could not be found." };
  return { ok: true, singular: config.singular, fields: config.fields, options, ...(row ? { row } : {}) };
}

/** Every row of one lookup the signed-in account has, so a popup can tell that a name is already taken. */
export async function referenceOptionsAction(resource: string): Promise<Option[]> {
  const user = await requireSession();
  if (!isDetailedResource(resource)) return [];
  return REFERENCE_OPTION_LOADERS[resource](user.id);
}

/** The existing row and form data, scoped to the signed-in account. */
export async function adminEditSpecAction(resource: string, id: number): Promise<ResourceFormSpec> {
  const user = await requireSession();
  if (!isResourceKey(resource)) return { ok: false, error: "That is not something this app manages." };
  if (resource === "categories" && user.role !== "admin") return { ok: false, error: SHARED_ONLY_ADMIN_EDITS };

  const config = RESOURCES[resource];
  const [options, rows] = await Promise.all([config.optionsFor(user.id), config.list(user.id)]);
  const row = rows.find((item) => item.id === id);
  if (!row) return { ok: false, error: "That item could not be found." };
  return { ok: true, singular: config.singular, fields: config.fields, options, row };
}

/** A row just made with its full form, as the option a picker chooses. */
export async function createdOptionAction(resource: string, id: number): Promise<QuickCreateResult> {
  const user = await requireSession();
  if (!isDetailedResource(resource)) return { ok: false, error: "That is not something this app manages." };
  const options = await REFERENCE_OPTION_LOADERS[resource](user.id);
  const option = options.find((row) => row.value === id);
  return option ? { ok: true, option } : { ok: false, error: "That was created but could not be found." };
}
