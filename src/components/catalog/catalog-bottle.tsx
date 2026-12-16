"use client";

import { formatSize } from "@/lib/expressions/sizes";
import * as React from "react";
import { cn } from "@/lib/utils";
import { SheetLookOnly, useNewLook } from "@/components/sheet/use-new-look";
import { SheetRow } from "@/components/sheet/sheet-row";
import { BARE_INPUT, CHIP, CHIP_LABEL } from "@/components/sheet/chip-styles";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Section, SectionContent, SectionDescription, SectionHeader, SectionTitle } from "@/components/ui/section";
import { Inferred } from "@/components/ui/inferred";
import { initialFieldValues } from "@/components/forms/field";
import { usePopup } from "@/components/popup/popup";
import { usePrefill } from "@/components/popup/use-prefill";
import {
  EMPTY_LINKS,
  ExpressionFields,
  LABEL_FIELDS,
  PhotoBox,
  initialLabelValues,
  withLabelChange,
  type LabelLinks,
} from "@/components/expressions/expression-form";
import { BottleFields } from "@/components/expressions/bottle-form";
import { SEALED, type OpenedLevelValue } from "@/components/bottles/opened-level";
import { PendingColas } from "@/components/expressions/cola-approvals";
import { RELEASE_COLUMNS } from "@/components/expressions/label-list-columns";
import { RowListEditor } from "@/components/expressions/row-list-editor";
import { VintageDefaultsNote } from "@/components/expressions/vintage-defaults-note";
import { serializeLinks } from "@/components/expressions/ordered-picker";
import { BOTTLE_FIELDS } from "@/lib/expressions/bottle-fields";
import { unshownErrors, type FieldError } from "@/lib/forms/unshown-errors";
import { guessNewLabel } from "@/lib/expressions/label-search";
import { withStatementAge } from "@/lib/expressions/whiskey-age";
import { withOption } from "@/lib/forms/values";
import { nameContextFor, type CategoryKind, type LabelDates } from "@/lib/expressions/rules";
import { formatNumeric } from "@/lib/utils";
import type { BottleSuggestions } from "@/lib/bottles/suggestions";
import type { FieldGroup } from "@/db/schema";
import type { Option } from "@/lib/admin/types";
import {
  catalogBottleAction,
  catalogLabelAction,
  type CatalogHit,
} from "@/app/(app)/bottles/add/actions";
import type { CatalogLabel } from "@/lib/expressions/catalog";
import { LabelSearchBox } from "./label-search-box";
import { useLabelSearch } from "./sheet/use-label-search";
import { PhotoSlot } from "@/components/photos/photo-slot";
import { inheritedPhotos, layoutFor, planPhotoSave, type SlotPhoto } from "@/lib/photos/photo-slot-model";
import { bottleTabTitle, type TabBottle } from "@/lib/bottles/tab-title";
import { ZoneHead } from "./sheet/zone-head";
import { BottleTabs } from "./sheet/bottle-tabs";
import { applyPhotoPlan } from "@/lib/photos/apply-plan";
import { categoryColor } from "@/lib/bottles/category-palette";

/** The first half of the page: still looking, a label chosen, or a new one being written. */
type Phase =
  | { kind: "search" }
  | { kind: "existing"; label: CatalogLabel; editing: boolean }
  | { kind: "new" };

type Staged = { file: File; url: string };

/** The stored bottle the sheet edits (mode "edit"): the loaders' values, shaped for the page. */
export type EditBottle = {
  id: number;
  /** The bottle row as `getBottle` returns it. */
  values: Record<string, string | number | boolean | null>;
  /** Opened, how full, and since when. */
  life: OpenedLevelValue;
  /** The bottle's photos as the slot starts from them: its saved order, the label photos it hides at the end (`savedSlotPhotos`). */
  photos: SlotPhoto[];
  /** The label's bottles, this one included, for the tab strip. */
  bottlesOfLabel: TabBottle[];
};

const NO_ERRORS = {
  label: {} as Record<string, string>,
  bottle: {} as Record<string, string>,
  message: null as string | null,
  /** Whether the message has been checked against what the page drew (see the effect in the form). */
  checked: true,
};

/**
 * The search-first Add bottle page (switched on per account in
 * Configuration). One page per physical bottle: find the label or start one,
 * then everything about this bottle and its photos, then one save. The label
 * and bottle stay separate records; only the order of entering them changes.
 */
/** The key a new label's typed vintages are offered to the bottle under: it has no id yet. */
const NEW_LABEL = -1;

export function CatalogBottle({
  labelOptions,
  bottleOptions,
  categoryGroups,
  categoryKinds,
  colaLookup,
  initialLabel,
  suggestions,
  releases,
  labelDates,
  title,
  note,
  mode = "add",
  editBottle,
}: {
  /** "edit": a stored bottle on the sheet (the label starts collapsed). The Add page is "add", the default. */
  mode?: "add" | "edit";
  editBottle?: EditBottle;
  /** The page title and the "trying this out" note: the form draws them, since the new look puts the title in the pinned bar. */
  title?: string;
  note?: React.ReactNode;
  labelOptions: Record<string, Option[]>;
  bottleOptions: Record<string, Option[]>;
  categoryGroups: Record<number, FieldGroup>;
  categoryKinds: Record<number, CategoryKind>;
  colaLookup: boolean;
  initialLabel: CatalogLabel | null;
  /** Past values for Picked By, Warehouse, Rick / Floor and Where It Lives. */
  suggestions: BottleSuggestions;
  /** Each label's vintages (by label id), for the Release choice. */
  releases: Record<number, Array<{ value: string; label: string }>>;
  /** Each label's dates (by label id), which the bottle goes by unless it has its own. */
  labelDates: Record<number, LabelDates>;
}) {
  const router = useRouter();
  const popup = usePopup();
  const edit = mode === "edit" && editBottle !== undefined && initialLabel !== null;
  const formRef = React.useRef<HTMLFormElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);

  const [phase, setPhase] = React.useState<Phase>(
    initialLabel ? { kind: "existing", label: initialLabel, editing: false } : { kind: "search" },
  );

  const [errors, setErrors] = React.useState(NO_ERRORS);

  // A failed save points at highlighted fields; any error the page did not draw (a field hidden for this
  // category, or one with no error slot) is named in the message instead of leaving it pointing at nothing.
  React.useEffect(() => {
    if (errors.checked || !errors.message) return;
    const drawn = [...(formRef.current?.querySelectorAll<HTMLElement>("[role=alert]") ?? [])].map((el) => el.textContent?.trim() ?? "");
    const named = (errs: Record<string, string>, fields: { name: string; label?: string }[]): FieldError[] =>
      Object.entries(errs).map(([key, message]) => ({ key, message, label: fields.find((f) => f.name === key)?.label ?? key }));
    const unshown = unshownErrors([...named(errors.label, LABEL_FIELDS), ...named(errors.bottle, BOTTLE_FIELDS)], drawn);
    setErrors({ ...errors, checked: true, message: unshown.length > 0 ? `${errors.message} Also check: ${unshown.join("; ")}` : errors.message });
  }, [errors]);

  // --- Search -------------------------------------------------------------
  const { query, setQuery, categoryId, setCategoryId, search, searching } = useLabelSearch(phase.kind === "search");
  const [picking, setPicking] = React.useState(false);

  // --- The label ------------------------------------------------------------
  const [labelOptionsState, setLabelOptions] = React.useState(labelOptions);
  const [labelValues, setLabelValues] = React.useState(() => initialFieldValues(LABEL_FIELDS, null));
  const [labelLinks, setLabelLinks] = React.useState<LabelLinks>(EMPTY_LINKS);
  // Edit mode: what the open label was when it was opened, to tell whether it has unsaved edits.
  const [labelBaseline, setLabelBaseline] = React.useState<string | null>(null);
  const [pendingTtb, setPendingTtb] = React.useState<string[]>([]);
  // Remounts the TTB picker, which keeps its own list, whenever a new label starts.
  const [colaKey, setColaKey] = React.useState(0);

  const guess = React.useMemo(
    () =>
      guessNewLabel(
        query,
        (labelOptionsState.brandId ?? []).map((o) => ({ id: o.value, name: o.label })),
        (labelOptionsState.categoryId ?? []).map((o) => ({ id: o.value, name: o.label })),
      ),
    [query, labelOptionsState],
  );

  const newLabelText = (() => {
    if (search?.code && search.hits.length === 0) {
      return search.code.kind === "upc" ? `New label with barcode ${search.code.value}` : `New label with TTB ID ${search.code.value}`;
    }
    if (query.trim() === "") return "New label";
    return guess.brandName ? `New label: ${guess.brandName} · ${guess.name}` : `New label: ${query.trim()}`;
  })();

  // Where focus goes once the next render is on screen: a field's id, the
  // search box, or the first field in error. Set alongside the state change
  // that renders it, and moved in an effect, which runs after the commit; a
  // requestAnimationFrame can fire before the new fields exist.
  const pendingFocus = React.useRef<string | null>(null);
  React.useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    if (target === "search") searchRef.current?.focus();
    else if (target === "error") formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    else document.getElementById(target)?.focus();
  });
  const focusLater = (target: string) => {
    pendingFocus.current = target;
  };

  const pick = async (hit: CatalogHit) => {
    setPicking(true);
    const label = await catalogLabelAction(hit.id).catch(() => null);
    setPicking(false);
    if (!label) {
      setErrors({ ...NO_ERRORS, message: "That label is gone. Search for it again." });
      return;
    }
    focusLater("bottle-pricePaid");
    setErrors(NO_ERRORS);
    // Photos added for a label that was dropped are not this label's; this label's own start the slot.
    setSlotPhotos(inheritedPhotos(label.photos));
    // A release chosen under a previously picked label is not this label's.
    // A label that is always single barrel starts the bottle with its own Single Barrel ticked.
    setBottleValues((prev) => ({ ...prev, releaseId: "", isSingleBarrel: label.values.alwaysSingleBarrel === true }));
    setPhase({ kind: "existing", label, editing: false });
  };

  const startNew = () => {
    const values = initialFieldValues(LABEL_FIELDS, null);
    const code = search?.code && search.hits.length === 0 ? search.code : null;
    if (code?.kind === "upc") {
      values.upc = code.value;
    } else if (query.trim() !== "") {
      if (guess.brandId !== null) values.brandId = String(guess.brandId);
      values.name = guess.name;
    }
    const category = categoryId ?? (code ? null : guess.categoryId);
    if (category !== null) values.categoryId = String(category);
    beginNew(values, code?.kind === "ttb" ? [code.value] : []);
  };

  /** A new label with these values, and nothing else carried over. */
  const beginNew = (values: ReturnType<typeof initialFieldValues>, ttb: string[]) => {
    setLabelValues(values);
    setLabelLinks(EMPTY_LINKS);
    setLabelPhotoFile(null);
    setLabelPhotoLink("");
    setPendingTtb(ttb);
    setSlotPhotos([]);
    setColaKey((key) => key + 1);
    setVintageRows([]);
    focusLater(values.brandId ? "expression-name" : "expression-brandId");
    setErrors(NO_ERRORS);
    setPhase({ kind: "new" });
  };

  const editChosen = (label: CatalogLabel) => {
    const values = { ...initialLabelValues(label.values, categoryGroups), ageYearsSource: label.values.ageYearsSource === "derived" ? "derived" : "entered", originCountryManual: label.values.originCountryManual === true, originRegionManual: label.values.originRegionManual === true };
    setLabelValues(values);
    setLabelLinks(label.links);
    setLabelBaseline(labelKey(values, label.links));
    setPhase({ kind: "existing", label, editing: true });
  };

  const backToSearch = () => {
    focusLater("search");
    setErrors(NO_ERRORS);
    setSlotPhotos([]);
    // The vintages typed for a label that was dropped go with it.
    setVintageRows([]);
    setPhase({ kind: "search" });
  };

  // --- The bottle -------------------------------------------------------------
  const [bottleOptionsState, setBottleOptions] = React.useState(bottleOptions);
  // A label that is always single barrel, chosen before the page opens, starts the bottle with its own Single Barrel ticked.
  const [bottleValues, setBottleValues] = React.useState<ReturnType<typeof initialFieldValues>>(() =>
    edit
      ? { ...initialFieldValues(BOTTLE_FIELDS, editBottle.values), ageYearsSource: editBottle.values.ageYearsSource === "derived" ? "derived" : "entered" }
      : { ...initialFieldValues(BOTTLE_FIELDS, null), ...(initialLabel?.values.alwaysSingleBarrel === true ? { isSingleBarrel: true } : {}) },
  );
  const [life, setLife] = React.useState(edit ? editBottle.life : SEALED);
  const [labelPhotoFile, setLabelPhotoFile] = React.useState<File | null>(null);
  const [labelPhotoLink, setLabelPhotoLink] = React.useState("");
  const [photos, setPhotos] = React.useState<Staged[]>([]);
  const [photoLink, setPhotoLink] = React.useState("");
  // The data-sheet look keeps every photo of this page in one list: the one slot (phase 5A). A photo is for the label or for this bottle only.
  // On a chosen label the slot starts with the label's own photos, which the bottle shows too and can hide.
  const [slotPhotos, setSlotPhotos] = React.useState<SlotPhoto[]>(() => (edit ? editBottle.photos : initialLabel ? inheritedPhotos(initialLabel.photos) : []));
  // A pasted link is still being checked: Save waits, since a photo that lands after Save would be left behind.
  const [photosChecking, setPhotosChecking] = React.useState(false);
  // Previews are object URLs; let them go when the page does.
  const photosRef = React.useRef(photos);
  React.useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  React.useEffect(() => () => photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)), []);

  // From the bulk editor's Expand on a new row: its bottle values, and (when it names no label that exists) a new label
  // started with its values. Applied once, after mount, since the values are in this tab's storage.
  const prefill = usePrefill();
  const prefilled = React.useRef(false);
  React.useEffect(() => {
    if (!prefill || prefilled.current) return;
    prefilled.current = true;
    const bottle = initialFieldValues(BOTTLE_FIELDS, prefill.bottle as Record<string, string | number | boolean | null>);
    setBottleValues((prev) => {
      const next = { ...prev };
      for (const name of Object.keys(prefill.bottle)) if (name in bottle) next[name] = bottle[name]!;
      return next;
    });
    if (!initialLabel) beginNew(initialFieldValues(LABEL_FIELDS, prefill.label as Record<string, string | number | boolean | null>), []);
    // Applied once; beginNew is made fresh each render and reads nothing that changes what it does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const added = [...files].filter((file) => file.type.startsWith("image/")).map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPhotos((prev) => [...prev, ...added]);
  };
  const removePhoto = (index: number) =>
    setPhotos((prev) => {
      URL.revokeObjectURL(prev[index]!.url);
      return prev.filter((_, i) => i !== index);
    });

  const bottleCategoryId = Number(phase.kind === "existing" && !phase.editing ? phase.label.values.categoryId : labelValues.categoryId);
  const bottleGroup = categoryGroups[bottleCategoryId] ?? "whiskey";

  // --- Vintages of a new label --------------------------------------------------
  // Typed with the label, written with it; the bottle can say it is one of them. The bottle's choice holds the
  // vintage's name (a new label has no ids yet), and the server turns it into the saved vintage's id.
  const [vintageRows, setVintageRows] = React.useState<Array<Record<string, string>>>([]);
  const hasVintages = phase.kind === "new" && !["vodka", "amaro", "liqueur"].includes(bottleGroup);
  const vintageNames = hasVintages ? vintageRows.map((row) => (row.name ?? "").trim()).filter((name) => name !== "") : [];
  React.useEffect(() => {
    // A vintage that was renamed or removed is no longer one to choose.
    if (phase.kind !== "new") return;
    setBottleValues((prev) => (prev.releaseId && !vintageNames.includes(String(prev.releaseId)) ? { ...prev, releaseId: "" } : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vintageNames.join("\n"), phase.kind]);

  // --- Saving -----------------------------------------------------------------
  const [saving, setSaving] = React.useState(false);
  const [savingLabel, setSavingLabel] = React.useState(false);
  // The edit page keeps to the sheet: its old look is the old form, which no longer serves this route.
  const sheetLook = useNewLook() || edit;

  // Edit mode: what the label has changed (its details, and its photos) decides the label's "Edited" mark and the Save text.
  const labelOpen = phase.kind === "existing" && phase.editing;
  const labelDetailsDirty = edit && labelOpen && labelBaseline !== null && labelKey(labelValues, labelLinks) !== labelBaseline;
  const photoPlan = React.useMemo(
    () => (edit ? planPhotoSave(editBottle.photos, slotPhotos, { newLabel: false, editing: true, bottleOpen: true }) : null),
    [edit, editBottle, slotPhotos],
  );
  const labelPhotosChanged = photoPlan !== null && (photoPlan.uploadToLabel.length > 0 || photoPlan.removeLabelPhotoIds.length > 0 || photoPlan.labelToBottle.length > 0 || photoPlan.bottleToLabel.length > 0);
  const labelEdited = labelDetailsDirty || labelPhotosChanged;

  const labelLinksInput = () => ({
    distilleryLinks: serializeLinks(labelLinks.distilleries),
    mashbillLinks: serializeLinks(labelLinks.mashbills),
    finishLinks: serializeLinks(labelLinks.finishes),
    ingredientLinks: JSON.stringify(labelLinks.ingredients ?? []),
  });

  /** "Save and collapse label": the label alone is written, the bottle's edits stay on the page. A failure leaves the label open with its errors. */
  const saveLabelOnly = async () => {
    if (phase.kind !== "existing" || saving || savingLabel) return;
    setSavingLabel(true);
    const result = await catalogBottleAction({ expressionId: phase.label.id, label: labelValues, links: labelLinksInput(), ttbIds: "", bottle: null }).catch((): null => null);
    if (!result || !result.ok) {
      focusLater("error");
      setSavingLabel(false);
      setErrors(
        result
          ? { label: result.labelErrors, bottle: {}, message: result.error, checked: false }
          : { ...NO_ERRORS, message: "Could not reach Rickhouse. Try again." },
      );
      return;
    }
    // The summary shows the label as it is now stored.
    const fresh = await catalogLabelAction(phase.label.id).catch((): null => null);
    setSavingLabel(false);
    setErrors(NO_ERRORS);
    setLabelBaseline(null);
    setPhase({ kind: "existing", label: fresh ?? phase.label, editing: false });
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase.kind === "search" || saving || savingLabel || photosChecking) return;

    const writesLabel = edit ? labelDetailsDirty : phase.kind === "new" || phase.editing;
    const form = formRef.current;
    setSaving(true);
    const result = await catalogBottleAction({
      expressionId: phase.kind === "existing" ? phase.label.id : null,
      label: writesLabel ? labelValues : null,
      links: writesLabel ? labelLinksInput() : null,
      ...(edit ? { bottleId: editBottle.id } : {}),
      ttbIds: String(form ? (new FormData(form).get("ttbIds") ?? "") : ""),
      ...(hasVintages && vintageNames.length > 0 ? { vintages: JSON.stringify(vintageRows), vintageName: String(bottleValues.releaseId ?? "") } : {}),
      bottle: { ...bottleValues, ...(phase.kind === "new" ? { releaseId: "" } : {}), isOpen: life.isOpen, fillPct: String(life.fillPct), dateOpened: life.isOpen ? life.dateOpened : "" },
    }).catch((): null => null);

    if (!result || !result.ok) {
      focusLater("error");
      setSaving(false);
      if (result) console.warn("[rickhouse] save failed", { labelErrors: result.labelErrors, bottleErrors: result.bottleErrors });
      setErrors(
        result
          ? { label: result.labelErrors, bottle: result.bottleErrors, message: result.error, checked: false }
          : { ...NO_ERRORS, message: "Could not reach Rickhouse. Try again." },
      );
      return;
    }

    // This page always sends a bottle, so one comes back; the action's label-only answer has no bottle to attach photos to.
    const savedBottleId = result.bottleId;
    if (savedBottleId === null) {
      setSaving(false);
      return;
    }
    // Photos go up once the bottle exists, through the photo routes. The bottle is saved either way; a failed upload is said on
    // its page, not lost.
    let photosFailed = false;
    const params = new URLSearchParams();
    /** A reply that is not JSON (an HTML size rejection, a gateway error) is a failed upload, not an exception: the bottle is already saved. */
    const postForAnswer = (url: string, body: FormData): Promise<{ ok: boolean; imageIds?: number[] }> =>
      fetch(url, { method: "POST", body }).then((response) => response.json() as Promise<{ ok: boolean; imageIds?: number[] }>).catch(() => ({ ok: false }));
    const post = (url: string, body: FormData) => postForAnswer(url, body).then((answer) => answer.ok);
    if (sheetLook) {
      // The slot: each photo goes where its tag says (see applyPhotoPlan). On a chosen label the person may have hidden some of its
      // photos or put one first. That is saved once, and only when something changed: a bottle left as it was keeps the default
      // order (its own photos, then the label's).
      // Editing: the plan is against the photos as the slot started (the saved order and what is hidden), so changing nothing plans nothing.
      const plan = edit ? photoPlan! : planPhotoSave([], slotPhotos, { newLabel: phase.kind === "new", editing: false, bottleOpen: false });
      const inheritedOrder = phase.kind === "existing" ? phase.label.photos.map((labelPhoto) => labelPhoto.id) : [];
      const applied = await applyPhotoPlan(plan, {
        expressionId: result.expressionId,
        bottleId: savedBottleId,
        ...(edit ? {} : { newLayout: phase.kind === "existing" ? (imageIds: number[]) => layoutFor(slotPhotos, imageIds, inheritedOrder) : undefined }),
      });
      if (applied.failed.includes("label")) params.set("labelPhoto", "failed");
      if (applied.failed.includes("bottle")) photosFailed = true;
      if (applied.failed.includes("order")) params.set("photoOrder", "failed");
    } else {
      const link = photoLink.trim();
      if (photos.length > 0 || link !== "") {
        const body = new FormData();
        for (const photo of photos) body.append("images", photo.file);
        if (link !== "") body.append("imageUrl", link);
        photosFailed = !(await post(`/api/bottles/${savedBottleId}/images`, body));
      }
      if (phase.kind === "new" && (labelPhotoFile || labelPhotoLink.trim())) {
        const body = new FormData();
        if (labelPhotoFile) body.append("photo", labelPhotoFile);
        else body.append("imageUrl", labelPhotoLink.trim());
        if (!(await post(`/api/expressions/${result.expressionId}/photo`, body))) params.set("labelPhoto", "failed");
      }
    }
    if (photosFailed) params.set("photos", "failed");

    // In the bulk editor's popup the save is reported to it (an upload that failed is not shown there; the bottle's page says so).
    if (popup) {
      popup.saved({ labelId: result.expressionId, bottleId: savedBottleId });
      return;
    }
    router.push(`/bottles/${savedBottleId}${params.size ? `?${params}` : ""}`);
    router.refresh();
  };

  const bottleFieldsEl = phase.kind === "search" ? null : (
    <BottleFields
      // The label is chosen above, not a field here, so the release list is keyed by it.
      values={phase.kind === "existing" ? { ...bottleValues, expressionId: String(phase.label.id) } : { ...bottleValues, expressionId: String(NEW_LABEL) }}
      releases={phase.kind === "new" ? { [NEW_LABEL]: vintageNames.map((name) => ({ value: name, label: name })) } : releases}
      labelDates={labelDates}
      onChange={(name, value) => setBottleValues((prev) => {
        const next = { ...prev, [name]: value };
        return bottleGroup === "whiskey" ? withStatementAge(prev, next, name) : next;
      })}
      options={bottleOptionsState}
      onOptionCreated={(name, option) => setBottleOptions((prev) => withOption(prev, name, option))}
      errors={errors.bottle}
      suggestions={suggestions}
      omit={["expressionId"]}
      fieldGroup={bottleGroup}
      categoryKind={categoryKinds[bottleCategoryId] ?? "american"}
      inheritedTequilaClass={String(labelValues.tequilaClass || (phase.kind === "existing" ? phase.label.values.tequilaClass : "") || "")}
      inheritedGinAged={Boolean(labelValues.isAgedGin ?? (phase.kind === "existing" ? phase.label.values.isAgedGin : false))}
      inheritedAged={Boolean(labelValues.isAged ?? (phase.kind === "existing" ? phase.label.values.isAged : false))}
      inheritedGinNas={Boolean(labelValues.isNas ?? (phase.kind === "existing" ? phase.label.values.isNas : false))}
      openedLevel={{ value: life, onChange: setLife, error: errors.bottle.dateOpened ?? errors.bottle.fillPct }}
    />
  );

  const errorNote = errors.message ? (
    <p role="alert" className="border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {errors.message}
    </p>
  ) : null;

  // --- Edit mode: the label zone (collapsed summary or open fields, the one photo slot beside it), then the bottle zone ---
  const editLabel = edit && phase.kind === "existing" ? phase.label : null;
  const slotFrame = categoryColor(
    (labelOpen ? labelOptionsState.categoryId?.find((option) => option.value === Number(labelValues.categoryId))?.label : editLabel?.category) ?? "",
  );
  const editBody = editLabel ? (
    <>
      <div className="pt-2">
        <p className="font-serif text-[32px] font-semibold leading-tight">{editLabel.brand} {editLabel.name}</p>
      </div>
      {errorNote}
      <ZoneHead
        first
        title="The Label"
        edited={labelEdited}
        scope={`Shared by ${editLabel.bottles} ${editLabel.bottles === 1 ? "bottle. A change here reaches it." : "bottles. A change here reaches all of them."}`}
      >
        {!labelOpen ? (
          <button type="button" className={ZONE_BUTTON} onClick={() => editChosen(editLabel)}>Edit label details</button>
        ) : labelDetailsDirty ? (
          <button type="button" className={ZONE_BUTTON} disabled={savingLabel || saving} onClick={saveLabelOnly}>
            {savingLabel ? <Loader2 className="mr-1 size-3 animate-spin" /> : null}Save and collapse label
          </button>
        ) : (
          <button type="button" className={ZONE_BUTTON} onClick={() => setPhase({ kind: "existing", label: editLabel, editing: false })}>Collapse label</button>
        )}
      </ZoneHead>
      {/* The slot stays in one place whether the label is open or not: moving it would remount it and drop the photos' previews. */}
      <div className="flex min-w-0 flex-col sm:flex-row sm:gap-3.5">
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {labelOpen ? (
            <ExpressionFields
              values={labelValues}
              onChange={(name, value) =>
                setLabelValues((prev) => withLabelChange(prev, name, value, (next) => nameContextFor(next, categoryGroups, categoryKinds)))
              }
              links={labelLinks}
              onLinksChange={setLabelLinks}
              options={labelOptionsState}
              onOptionCreated={(name, option) => setLabelOptions((prev) => withOption(prev, name, option))}
              categoryGroups={categoryGroups}
              categoryKinds={categoryKinds}
              errors={errors.label}
            />
          ) : (
            <ChosenLabel sheet label={editLabel} editing={false} summaryOnly onChange={backToSearch} onEdit={() => {}} onStopEditing={() => {}} />
          )}
        </div>
        <div
          className="shrink-0 border-t-2 border-section-rule pt-[14px] sm:w-[100px]"
          style={{ "--photo-frame": slotFrame.hex, "--photo-ink": slotFrame.dark ? "#ffffff" : "#171717" } as React.CSSProperties}
        >
          <PhotoSlot value={slotPhotos} onChange={setSlotPhotos} onCheckingChange={setPhotosChecking} newLabel={false} editing bottleOpen frame={slotFrame} />
        </div>
      </div>

      <ZoneHead
        title="The Bottle"
        scope={`Only this bottle: ${bottleTabTitle(editBottle!.bottlesOfLabel.find((b) => b.id === editBottle!.id) ?? { id: editBottle!.id, pickName: null, barrelNumber: null, batch: null })}`}
      />
      <BottleTabs
        idPrefix="bottle"
        bottles={editBottle!.bottlesOfLabel}
        selected={editBottle!.id}
        addHref={`/bottles/add?expression=${editLabel.id}`}
        onSelect={(id) => { if (id !== editBottle!.id) router.push(`/bottles/${id}/edit`); }}
      />
      <div role="tabpanel" id="bottle-panel" aria-labelledby={`bottle-tab-${editBottle!.id}`} className="flex flex-col gap-6">
        {bottleFieldsEl}
      </div>
    </>
  ) : null;

  /** "The Label" / "The Bottle" as the data sheet draws them: one line, a little air above it, the note inline. */
  const sheetHeading = (text: string, sub?: React.ReactNode, className?: string) => (
    <div className={cn("flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-2.5", className)}>
      <h2 className="text-base font-semibold leading-tight">
        {text}
        {sub ? <span className="ml-2 font-sans text-xs font-normal text-muted-foreground">{sub}</span> : null}
      </h2>
    </div>
  );
  const backToSearchLink = (
    <button type="button" onClick={backToSearch} className="text-foreground underline underline-offset-2 hover:no-underline">Back to search</button>
  );
  const newLabelSub = (
    <>
      · {query.trim() !== "" ? <>new, from &ldquo;{query.trim()}&rdquo;</> : "a blank label"}
      {query.trim() !== "" && guess.brandId === null && !search?.code ? " (no brand on file matched, so choose or create it below)" : null}
      {" · "}{backToSearchLink}
    </>
  );

  const Look = edit ? SheetLookOnly : React.Fragment;
  return (
    <Look>
    {title && !sheetLook ? (
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="page-title">{title}</h1>
        {note}
      </div>
    ) : null}
    <form ref={formRef} onSubmit={submit} className={cn("flex flex-col", sheetLook ? "-mt-4 gap-5" : "gap-8")} noValidate>
      {edit ? editBody : null}
      {!edit ? (<>
      <Section>
        {sheetLook ? sheetHeading("The Label", phase.kind === "new" ? newLabelSub : undefined) : (
        <SectionHeader>
          <SectionTitle>
            <span className="mr-2 tabular-nums text-muted-foreground">1</span>The label
          </SectionTitle>
          <SectionDescription>
            {phase.kind === "search"
              ? "Search everything on the bottle in your hand: brand, name, distillery, a barcode, or a TTB ID."
              : phase.kind === "new"
                ? "A new label: the product itself, shared by every bottle of it you will ever own."
                : "The product this bottle is. Its specs are shared by every bottle of it."}
          </SectionDescription>
        </SectionHeader>
        )}
        <SectionContent>
          {phase.kind === "search" ? (
            <div className="relative">
              <LabelSearchBox
                query={query}
                onQueryChange={setQuery}
                categoryId={categoryId}
                onCategoryChange={setCategoryId}
                search={search}
                searching={searching || picking}
                newLabelText={newLabelText}
                onPick={pick}
                onNew={startNew}
                inputRef={searchRef}
                sheet={sheetLook}
              />
            </div>
          ) : null}

          {phase.kind === "existing" ? (
            <ChosenLabel
              sheet={sheetLook}
              label={phase.label}
              editing={phase.editing}
              onChange={backToSearch}
              onEdit={() => editChosen(phase.label)}
              onStopEditing={() => setPhase({ ...phase, editing: false })}
            />
          ) : null}

          {phase.kind === "new" && !sheetLook ? (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {query.trim() !== "" ? (
                  <>
                    Started from &ldquo;<span className="text-foreground">{query.trim()}</span>&rdquo;.
                    {guess.brandId === null && !search?.code ? " No brand on file matched, so choose or create it below." : null}
                  </>
                ) : (
                  "Starting from a blank label."
                )}
              </p>
              <Button type="button" variant="outline" size="sm" onClick={backToSearch}>
                Back to search
              </Button>
            </div>
          ) : null}
        </SectionContent>
      </Section>

      {phase.kind === "new" || (phase.kind === "existing" && phase.editing) ? (
        <div className={cn("flex flex-col gap-6", !sheetLook && "border-l-2 border-border pl-4 sm:pl-6")}>
          <ExpressionFields
            values={labelValues}
            onChange={(name, value) =>
              setLabelValues((prev) =>
                withLabelChange(prev, name, value, (next) => nameContextFor(next, categoryGroups, categoryKinds)),
              )
            }
            links={labelLinks}
            onLinksChange={setLabelLinks}
            options={labelOptionsState}
            onOptionCreated={(name, option) => setLabelOptions((prev) => withOption(prev, name, option))}
            categoryGroups={categoryGroups}
            categoryKinds={categoryKinds}
            errors={errors.label}
            photoSlot={phase.kind === "new" ? sheetLook ? (
              <PhotoSlot value={slotPhotos} onChange={setSlotPhotos} onCheckingChange={setPhotosChecking} newLabel frame={categoryColor(labelOptionsState.categoryId?.find((option) => option.value === Number(labelValues.categoryId))?.label ?? "")} />
            ) : <PhotoBox
              file={labelPhotoFile}
              link={labelPhotoLink}
              onFile={setLabelPhotoFile}
              onLink={setLabelPhotoLink}
            /> : undefined}
          />
          {hasVintages ? (
            <Section>
              <SectionHeader>
                <SectionTitle>Vintages</SectionTitle>
                <SectionDescription>
                  Batches or yearly editions of this label, if it has them. The bottle below can say which one it is, and takes
                  its proof, age and MSRP unless the bottle says otherwise.
                </SectionDescription>
              </SectionHeader>
              <SectionContent>
                <RowListEditor
                  name="releases"
                  idPrefix="catalog-vintage"
                  addLabel="Add a vintage"
                  columns={RELEASE_COLUMNS}
                  sheet={sheetLook}
                  sheetBreakAfter="proof"
                  // The editor starts from what is held here, so it shows the same rows that would be saved if it is unmounted
                  // (the category switched to vodka and back) and mounted again.
                  initialRows={vintageRows}
                  toText={(rows) => JSON.stringify(rows)}
                  onChange={setVintageRows}
                  {...(errors.label.releases ? { error: errors.label.releases } : {})}
                />
                <VintageDefaultsNote label={labelValues} />
              </SectionContent>
            </Section>
          ) : null}
          {phase.kind === "new" ? (
            <PendingColas
              key={colaKey}
              className="border-t border-foreground pt-3"
              brandName={labelOptionsState.brandId?.find((o) => String(o.value) === String(labelValues.brandId))?.label ?? ""}
              labelName={typeof labelValues.name === "string" ? labelValues.name : ""}
              distilleryIds={labelLinks.distilleries.map((row) => row.id).filter((id) => id > 0)}
              lookupEnabled={colaLookup}
              initialTtbIds={pendingTtb}
            />
          ) : null}
        </div>
      ) : null}

      {phase.kind === "search" ? (
        sheetLook ? <h2 className="text-base font-semibold leading-tight text-muted-foreground">The Bottle</h2> : (
        <p className="text-sm text-muted-foreground">
          <span className="mr-2 tabular-nums">2</span>The bottle in your hand, once the label is chosen.
        </p>
        )
      ) : (
        <>
          <div className="flex flex-col gap-6">
            {sheetLook ? sheetHeading("The Bottle", undefined, "pt-4") : (
              <h2 className="text-2xl leading-tight tracking-tight">
                <span className="mr-2 tabular-nums text-muted-foreground">2</span>The bottle in your hand
              </h2>
            )}
            {bottleFieldsEl}
          </div>

          {sheetLook ? (
            // A new label's photos are all in the one slot beside its form; a chosen label has no label form, so the slot is here.
            phase.kind === "new" ? null : (
              <Section>
                <SectionHeader>
                  <SectionTitle>Photos</SectionTitle>
                </SectionHeader>
                <SectionContent>
                  <PhotoSlot value={slotPhotos} onChange={setSlotPhotos} onCheckingChange={setPhotosChecking} newLabel={false} frame={categoryColor(phase.kind === "existing" ? phase.label.category ?? "" : "")} />
                </SectionContent>
              </Section>
            )
          ) : (
          <Section>
            <SectionHeader>
              <SectionTitle>Bottle photos</SectionTitle>
            </SectionHeader>
            <SectionContent className={sheetLook ? "flex flex-wrap items-center gap-1.5 pb-1" : "flex flex-wrap gap-3"}>
              {photos.map((photo, i) => (
                <div key={photo.url} className={cn("relative border bg-muted", sheetLook ? "size-14 border-foreground" : "size-28 border-border")}>
                  <Image src={photo.url} alt={`Photo ${i + 1}`} fill unoptimized className="object-contain p-1" />
                  {i === 0 ? (
                    <span className="absolute bottom-0 left-0 bg-foreground px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-background">
                      Catalog
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => removePhoto(i)}
                    aria-label={`Remove photo ${i + 1}`}
                    className="absolute right-1 top-1 bg-background/90 p-0.5 hover:text-destructive"
                  >
                    <X className={sheetLook ? "size-3" : "size-4"} />
                  </button>
                </div>
              ))}
              <label className={sheetLook
                ? "inline-flex h-[25px] cursor-pointer items-center gap-1 border border-dashed border-foreground px-2 text-[12px] leading-none text-muted-foreground hover:text-foreground focus-within:ring-2 focus-within:ring-ring"
                : "flex size-28 cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-border text-sm text-muted-foreground hover:border-foreground hover:text-foreground focus-within:ring-2 focus-within:ring-ring"}>
                {sheetLook ? "+ Add photos" : <><ImagePlus className="size-5" />Add photos</>}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(event) => {
                    addPhotos(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
              {sheetLook ? (
                // A chip, not a form row: the link is one short input beside the photos, kept to the page's width.
                <label className={cn(CHIP, "min-w-0 max-w-full")}>
                  <span className={CHIP_LABEL}>Or a link</span>
                  <input
                    id="photo-link" type="url" inputMode="url" placeholder="https://" aria-label="Or a link to a photo"
                    value={photoLink} onChange={(event) => setPhotoLink(event.target.value)}
                    className={cn(BARE_INPUT, "w-[200px] max-w-full")}
                  />
                </label>
              ) : (
              <div className="flex w-full flex-col gap-1.5">
                <Label htmlFor="photo-link">Or a link to a photo</Label>
                <Input
                  id="photo-link"
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  value={photoLink}
                  onChange={(event) => setPhotoLink(event.target.value)}
                  className="max-w-md"
                />
              </div>
              )}
            </SectionContent>
          </Section>
          )}
        </>
      )}

      </>) : null}

      {errors.message && !edit ? errorNote : null}

      <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end", sheetLook && "order-first sticky top-0 z-30 -mx-1 border-b border-border bg-background/95 px-1 py-2 sm:justify-between")}>
        {sheetLook && title ? <h1 className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">{title}</h1> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        {popup ? (
          <Button type="button" variant="outline" onClick={popup.close} className={sheetLook ? BAR_BUTTON : undefined}>
            Cancel
          </Button>
        ) : (
          <Button type="button" variant="outline" asChild className={sheetLook ? BAR_BUTTON : undefined}>
            <Link href="/bottles">Cancel</Link>
          </Button>
        )}
        {phase.kind !== "search" ? (
          <Button type="submit" disabled={saving || savingLabel || photosChecking} title={photosChecking ? "Waiting for the photo link to be checked" : undefined} className={sheetLook ? BAR_BUTTON : undefined}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {phase.kind === "new" || (edit && labelEdited) ? "Save label and bottle" : "Save bottle"}
          </Button>
        ) : null}
        </div>
      </div>
    </form>
    </Look>
  );
}

/** A label's values and lists as one string, to tell whether the open label differs from what was loaded. */
const labelKey = (values: unknown, links: LabelLinks) => JSON.stringify([values, links]);

/** A zone header's button: the chip measure, outlined. */
const ZONE_BUTTON = "inline-flex h-[26px] items-center whitespace-nowrap border border-foreground bg-card px-2.5 text-[12px] font-medium leading-none hover:bg-foreground hover:text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

/** The title bar's buttons in the sheet's measure: 25px, 12px type, like a chip. */
const BAR_BUTTON = "h-[25px] px-3 text-[12px]";

/** A chosen label, read back so you can see it is the right one before going on. */
function ChosenLabel({
  label,
  editing,
  onChange,
  onEdit,
  onStopEditing,
  sheet = false,
  summaryOnly = false,
}: {
  sheet?: boolean;
  /** Edit mode: the zone header has the buttons and says how many bottles share the label, so this is the summary alone. */
  summaryOnly?: boolean;
  label: CatalogLabel;
  editing: boolean;
  onChange: () => void;
  onEdit: () => void;
  onStopEditing: () => void;
}) {
  const specs = [
    label.category,
    label.proof ? `${formatNumeric(label.proof)} proof` : null,
    label.age,
    formatSize(label.sizeMl),
  ].filter(Boolean);

  if (sheet) {
    // The data-sheet look: the same rows as the form below it, read only. The label's name, its specs as chips, the buttons as chips.
    const readChip = "inline-flex h-[25px] items-center whitespace-nowrap border border-foreground bg-card px-2 text-[12px] leading-none";
    const buttonChip = "inline-flex h-[25px] items-center whitespace-nowrap border border-foreground bg-card px-2 text-[12px] font-semibold leading-none hover:bg-foreground hover:text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
    return (
      <div className="flex flex-col border-t-2 border-foreground pt-2">
        <SheetRow label="Label">
          <span className="text-[13px] font-semibold">{label.brand} {label.name}</span>
          {specs.map((spec) => <span key={String(spec)} className={readChip}>{spec}</span>)}
          {summaryOnly ? null : (
            <span className="ml-auto flex flex-wrap gap-1.5">
              <button type="button" className={buttonChip} onClick={editing ? onStopEditing : onEdit}>{editing ? "Keep the label as it was" : "Edit label details"}</button>
              <button type="button" className={buttonChip} onClick={onChange}>Choose another</button>
            </span>
          )}
        </SheetRow>
        {!editing && label.distilleries.length > 0 ? (
          <SheetRow label="Distilled by">
            <span className="text-[12px]">
              {label.distilleries.map((d, i) => (
                <React.Fragment key={d.name}>{i > 0 ? ", " : null}{d.inferred ? <Inferred>{d.name}</Inferred> : d.name}</React.Fragment>
              ))}
            </span>
          </SheetRow>
        ) : null}
        {!editing && label.mashbills.length > 0 ? <SheetRow label="Mashbill"><span className="text-[12px]">{label.mashbills.join("; ")}</span></SheetRow> : null}
        {!editing && label.finishes.length > 0 ? <SheetRow label="Finish"><span className="text-[12px]">{label.finishes.join(", ")}</span></SheetRow> : null}
        {summaryOnly ? null : <p className="py-[7px] text-[12px] text-muted-foreground">
          {editing
            ? "Changes here are saved to the label with this bottle, and reach every bottle of it. "
            : label.bottles === 0
              ? "None of this label on your shelf yet. "
              : `You have ${label.bottles === 1 ? "1 bottle" : `${label.bottles} bottles`} of this. `}
          <Link href={`/expressions/${label.id}`} className="text-foreground underline underline-offset-2 hover:no-underline" target="_blank">Open the label</Link>
        </p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xl">
            {label.brand} <span className="text-accent">{label.name}</span>
          </p>
          <p className="text-sm text-muted-foreground">{specs.join(" · ")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={editing ? onStopEditing : onEdit}>
            {editing ? "Keep the label as it was" : "Edit label details"}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onChange}>
            Choose another
          </Button>
        </div>
      </div>
      {!editing ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          {label.distilleries.length > 0 ? (
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Distilleries</dt>
              <dd>
                {label.distilleries.map((d, i) => (
                  <React.Fragment key={d.name}>
                    {i > 0 ? ", " : null}
                    {d.inferred ? <Inferred>{d.name}</Inferred> : d.name}
                  </React.Fragment>
                ))}
              </dd>
            </div>
          ) : null}
          {label.mashbills.length > 0 ? (
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Mashbills</dt>
              <dd>{label.mashbills.join("; ")}</dd>
            </div>
          ) : null}
          {label.finishes.length > 0 ? (
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Finishes</dt>
              <dd>{label.finishes.join(", ")}</dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          Changes here are saved to the label with this bottle, and reach every bottle of it.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {label.bottles === 0
          ? "None of this label on your shelf yet."
          : `You have ${label.bottles === 1 ? "1 bottle" : `${label.bottles} bottles`} of this. `}
        <Link href={`/expressions/${label.id}`} className="text-primary underline underline-offset-2 hover:no-underline" target="_blank">
          Open the label
        </Link>
      </p>
    </div>
  );
}
