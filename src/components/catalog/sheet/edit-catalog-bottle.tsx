"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { initialFieldValues } from "@/components/forms/field";
import { SheetLookOnly } from "@/components/sheet/use-new-look";
import { usePopup } from "@/components/popup/popup";
import { PhotoSlot } from "@/components/photos/photo-slot";
import { BottleFields } from "@/components/expressions/bottle-form";
import { ExpressionFields, LABEL_FIELDS, initialLabelValues, withLabelChange, type LabelLinks } from "@/components/expressions/expression-form";
import { serializeLinks } from "@/components/expressions/ordered-picker";
import { SEALED, type OpenedLevelValue } from "@/components/bottles/opened-level";
import { BOTTLE_FIELDS } from "@/lib/expressions/bottle-fields";
import { nameContextFor, proofSpread, type CategoryKind, type LabelDates } from "@/lib/expressions/rules";
import { withStatementAge } from "@/lib/expressions/whiskey-age";
import { withOption } from "@/lib/forms/values";
import { categoryColor } from "@/lib/bottles/category-palette";
import type { BottleSuggestions } from "@/lib/bottles/suggestions";
import { bottleTabTitle, type TabBottle } from "@/lib/bottles/tab-title";
import { applyPhotoPlan } from "@/lib/photos/apply-plan";
import { inheritedPhotos, planPhotoSave, type SlotPhoto, type VintageCarry } from "@/lib/photos/photo-slot-model";
import { isOwnPhoto, planMovePhotos, restoreOwnPhotos } from "./move-photo-plan";
import type { CatalogLabel } from "@/lib/expressions/catalog";
import type { FieldGroup } from "@/db/schema";
import type { Option } from "@/lib/admin/types";
import { catalogBottleAction, catalogLabelAction } from "@/app/(app)/bottles/add/actions";
import { DeleteBar } from "./delete-bar";
import { LabelSearchPanel } from "./label-search-panel";
import { MoveBanner } from "./move-banner";
import { useMoveTarget } from "./use-move-target";
import { photosKey, useUnsavedGuard, valuesKey } from "./use-unsaved-guard";
import { EditBottleZone } from "./edit-bottle-zone";
import { EditLabelZone } from "./edit-label-zone";
import { ExistingLabelSections, type ExistingLabelData } from "./existing-label-sections";
import { BAR_BUTTON, ZONE_BUTTON } from "./styles";
import { NO_ERRORS, useSaveErrors } from "./use-save-errors";

/** The stored bottle the sheet edits: the loaders' values, shaped for the page. */
export type EditBottle = {
  id: number;
  /** The bottle row as `getBottle` returns it. */
  values: Record<string, string | number | boolean | null>;
  /** Opened, how full, and since when. */
  life: OpenedLevelValue;
  /** The bottle's photos as the slot starts from them: its saved order, the label photos it hides at the end (`savedSlotPhotos`). */
  photos: SlotPhoto[];
  /** The bottle's vintage photo in its saved layout, which the slot does not hold but a layout save must keep (`vintageCarry`). */
  vintage: VintageCarry | null;
  /** The bottle has layout rows, so a photo added now comes after every placed one (`bottlePhotosFor`). */
  savedLayout?: boolean;
};

/** What the label and the list pickers hold, as one string, to tell whether the open label differs from what was loaded. */
const labelKey = (values: unknown, links: LabelLinks) => JSON.stringify([values, links]);

const labelLinksInput = (links: LabelLinks) => ({
  distilleryLinks: serializeLinks(links.distilleries),
  mashbillLinks: serializeLinks(links.mashbills),
  finishLinks: serializeLinks(links.finishes),
  ingredientLinks: JSON.stringify(links.ingredients ?? []),
});

/**
 * An existing label's sheet: a stored bottle (`editBottle`), or the label alone (`editBottle` null: the label's own page).
 *
 * A stored bottle on the data sheet: its label collapsed above it (open on request), its sibling bottles as tabs, the bottle's rows
 * with the fuel gauge, one photo slot, one Save. "Save and collapse label" writes the label alone and stays on the page; the bar's
 * Save writes the bottle (and the label too when its details changed) and photos, then goes to the bottle's page (or reports to the popup).
 */
export function EditCatalogBottle({
  labelOptions,
  bottleOptions,
  categoryGroups,
  categoryKinds,
  initialLabel,
  suggestions,
  releases,
  labelVersions,
  labelDates,
  title,
  editBottle,
  bottlesOfLabel,
  existing,
}: {
  title?: string;
  labelOptions: Record<string, Option[]>;
  bottleOptions: Record<string, Option[]>;
  categoryGroups: Record<number, FieldGroup>;
  categoryKinds: Record<number, CategoryKind>;
  initialLabel: CatalogLabel;
  suggestions: BottleSuggestions;
  releases: Record<number, Array<{ value: string; label: string }>>;
  /** Each label's older names (by label id), for the Label Version choice. */
  labelVersions?: Record<number, Array<{ value: string; label: string }>>;
  labelDates: Record<number, LabelDates>;
  /** Null: the label's own page, open, with no bottle picked and a label-only Save. */
  editBottle: EditBottle | null;
  /** The label's bottles, the picked one included, for the tab strip. */
  bottlesOfLabel: TabBottle[];
  existing: ExistingLabelData;
}) {
  const labelPage = editBottle === null;
  const router = useRouter();
  const popup = usePopup();
  const formRef = React.useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useSaveErrors(formRef);
  // Moves focus to the first field in error once the failed save's errors are drawn.
  const [focusErrors, setFocusErrors] = React.useState(0);
  React.useEffect(() => {
    if (focusErrors > 0) formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [focusErrors]);

  // --- The label -----------------------------------------------------------------
  const [label, setLabel] = React.useState(initialLabel);
  const [labelOpen, setLabelOpen] = React.useState(labelPage);
  const [labelOptionsState, setLabelOptions] = React.useState(labelOptions);
  const openValues = (): ReturnType<typeof initialFieldValues> => ({
    ...initialLabelValues(label.values, categoryGroups),
    ageYearsSource: label.values.ageYearsSource === "derived" ? "derived" : "entered",
    originCountryManual: label.values.originCountryManual === true,
    originRegionManual: label.values.originRegionManual === true,
  });
  const [labelValues, setLabelValues] = React.useState(() => (labelPage ? openValues() : initialFieldValues(LABEL_FIELDS, null)));
  const [labelLinks, setLabelLinks] = React.useState<LabelLinks>(() => (labelPage ? label.links : { distilleries: [], mashbills: [], finishes: [], ingredients: [] }));
  // What the open label was when it was opened, to tell whether it has unsaved edits.
  const [labelBaseline, setLabelBaseline] = React.useState<string | null>(() => (labelPage ? labelKey(openValues(), label.links) : null));
  // The older names or vintages were changed (their rows are read from the form when the label is written).
  const [sectionsEdited, setSectionsEdited] = React.useState(false);

  const openLabel = () => {
    const values = openValues();
    setLabelValues(values);
    setLabelLinks(label.links);
    setLabelBaseline(labelKey(values, label.links));
    setLabelOpen(true);
  };
  const labelDirty = labelOpen && ((labelBaseline !== null && labelKey(labelValues, labelLinks) !== labelBaseline) || sectionsEdited);
  /** The older names and vintages as the form holds them: sent whenever the label is written, and left out when their sections are not on the page. */
  const sectionRows = () => {
    const form = formRef.current ? new FormData(formRef.current) : null;
    const names = form?.get("otherNames");
    const vintages = form?.get("releases");
    return { ...(typeof names === "string" ? { otherNames: names } : {}), ...(typeof vintages === "string" ? { releases: vintages } : {}) };
  };

  // --- The bottle ------------------------------------------------------------------
  const [bottleOptionsState, setBottleOptions] = React.useState(bottleOptions);
  const [bottleValues, setBottleValues] = React.useState<ReturnType<typeof initialFieldValues>>(() => ({
    ...initialFieldValues(BOTTLE_FIELDS, editBottle?.values ?? null),
    ageYearsSource: editBottle?.values.ageYearsSource === "derived" ? "derived" : "entered",
  }));
  const [life, setLife] = React.useState(editBottle?.life ?? SEALED);

  // --- Photos: the plan is against the photos as the slot started, so changing nothing plans nothing ---------------
  // On the label's own page they are the label's photos, and nothing is a bottle's.
  const startPhotos = React.useMemo(() => editBottle?.photos ?? inheritedPhotos(initialLabel.photos), [editBottle, initialLabel.photos]);
  const [slotPhotos, setSlotPhotos] = React.useState(startPhotos);
  const [photosChecking, setPhotosChecking] = React.useState(false);

  // --- Change label: the bottle is moving to another label (nothing is written until Save) ---------------------
  // What the page held before the move, for Undo. Kept in a ref that follows every render, because the target loads after the click.
  const latest = React.useRef({ slotPhotos, bottleValues });
  React.useEffect(() => { latest.current = { slotPhotos, bottleValues }; });
  const before = React.useRef<typeof latest.current | null>(null);
  const move = useMoveTarget(initialLabel.id, (target) => {
    before.current = latest.current;
    // The label version and vintage are the old label's: they reset. The slot shows the bottle's own photos, then the target's.
    setBottleValues((prev) => ({ ...prev, expressionNameId: "", releaseId: "" }));
    setSlotPhotos((prev) => [...prev.filter(isOwnPhoto), ...inheritedPhotos(target.label.photos)]);
  });
  const moving = move.moving;
  const undoMove = () => {
    const snap = before.current;
    if (snap) {
      // Only what the move changed comes back: the label's photos dropped at the start, and the version and vintage. Edits made since stay.
      setSlotPhotos((prev) => [...restoreOwnPhotos(prev, startPhotos), ...snap.slotPhotos.filter((photo) => photo.source.kind === "label")]);
      setBottleValues((prev) => ({ ...prev, expressionNameId: snap.bottleValues.expressionNameId ?? "", releaseId: snap.bottleValues.releaseId ?? "" }));
    }
    before.current = null;
    setErrors(NO_ERRORS);
    move.clear();
  };

  const photoPlan = React.useMemo(
    () =>
      moving
        // The target's photos are read-only and the old label's are not on the page: the plan covers only this bottle's own photos, and writes
        // no layout (the server clears the old label's rows; the default order is the bottle's own photos, then the label's).
        // Planned the other way, the old label's photos would look removed and be deleted for every bottle that shares them.
        ? planMovePhotos(startPhotos, slotPhotos)
        : planPhotoSave(startPhotos, slotPhotos, { newLabel: false, editing: true, bottleOpen: !labelPage, savedLayout: editBottle?.savedLayout }),
    [startPhotos, slotPhotos, labelPage, moving, editBottle?.savedLayout],
  );
  const labelPhotosChanged = photoPlan.uploadToLabel.length > 0 || photoPlan.removeLabelPhotoIds.length > 0 || photoPlan.labelToBottle.length > 0 || photoPlan.bottleToLabel.length > 0;
  const labelEdited = !moving && (labelDirty || labelPhotosChanged);

  // --- Unsaved changes: a tab click asks first. Dirty is "differs from what the page opened with", so typing a value back is not a change. ---
  const [openedWith] = React.useState(() => valuesKey([bottleValues, life]));
  const dirty =
    moving !== null || labelDirty || valuesKey([bottleValues, life]) !== openedWith || photosKey(slotPhotos) !== photosKey(startPhotos);
  // "Save and switch" is the sheet's own Save, told where to go once it has saved (a failed save stays, with its errors).
  const afterSave = React.useRef<(() => void) | null>(null);
  const { guard, prompt: unsavedPrompt } = useUnsavedGuard(dirty, (go) => {
    afterSave.current = go;
    formRef.current?.requestSubmit();
  });

  // --- Saving -------------------------------------------------------------------------
  const [saving, setSaving] = React.useState(false);
  const [savingLabel, setSavingLabel] = React.useState(false);

  const failed = (result: { labelErrors: Record<string, string>; bottleErrors: Record<string, string>; error: string } | null) => {
    setFocusErrors((n) => n + 1);
    setErrors(
      result
        ? { label: result.labelErrors, bottle: result.bottleErrors, message: result.error, checked: false }
        : { ...NO_ERRORS, message: "Could not reach Rickhouse. Try again." },
    );
  };

  /** "Save and collapse label": the label alone is written, the bottle's edits stay on the page. A failure leaves the label open with its errors. */
  const saveLabelOnly = async (): Promise<boolean> => {
    if (saving || savingLabel) return false;
    setSavingLabel(true);
    const result = await catalogBottleAction({ expressionId: label.id, label: labelValues, links: labelLinksInput(labelLinks), ttbIds: "", ...sectionRows(), bottle: null }).catch((): null => null);
    if (!result || !result.ok) {
      setSavingLabel(false);
      failed(result ? { labelErrors: result.labelErrors, bottleErrors: {}, error: result.error } : null);
      return false;
    }
    // The summary shows the label as it is now stored.
    const fresh = await catalogLabelAction(label.id).catch((): null => null);
    setSavingLabel(false);
    setErrors(NO_ERRORS);
    setLabelBaseline(null);
    setSectionsEdited(false);
    if (fresh) setLabel(fresh);
    setLabelOpen(false);
    // The older names and vintages are read again, for when the label is opened next.
    router.refresh();
    return true;
  };

  // Change label with the label edited (or its photos changed) asks first: a move saves none of it. Staged label photos cannot be written on
  // their own, so with those the choice is only to discard or stay; typed label values can be saved first, through the same label save.
  const { guard: guardLabelEdits, prompt: labelEditsPrompt } = useUnsavedGuard(
    labelEdited,
    async (go) => { if (await saveLabelOnly()) go(); },
    {
      message: "The label has changes that are not saved. Moving the bottle does not save them.",
      save: labelPhotosChanged ? null : "Save label and continue",
      discard: "Discard and continue",
      onDiscard: () => {
        setLabelOpen(false);
        setLabelBaseline(null);
        setSectionsEdited(false);
        setErrors(NO_ERRORS);
        setSlotPhotos((prev) => [...restoreOwnPhotos(prev, startPhotos), ...startPhotos.filter((photo) => photo.source.kind === "label")]);
      },
    },
  );

  /** The label's own page: the label alone is written, with its photos, and the page goes to the label (or reports to the popup). */
  const saveLabelPage = async (then: (() => void) | null) => {
    setSaving(true);
    const result = await catalogBottleAction({ expressionId: label.id, label: labelValues, links: labelLinksInput(labelLinks), ttbIds: "", ...sectionRows(), bottle: null }).catch((): null => null);
    if (!result || !result.ok) {
      setSaving(false);
      failed(result ? { labelErrors: result.labelErrors, bottleErrors: {}, error: result.error } : null);
      return;
    }
    // The label is saved either way; a photo step that failed is said on its page.
    const applied = await applyPhotoPlan(photoPlan, { expressionId: result.expressionId, bottleId: null });
    if (then) {
      popup?.saved({ labelId: result.expressionId }, { stay: true });
      then();
      return;
    }
    if (popup) {
      popup.saved({ labelId: result.expressionId });
      return;
    }
    router.push(`/expressions/${result.expressionId}${applied.failed.length ? "?photo=failed" : ""}`);
    router.refresh();
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    // A submit from a form inside a dialog reaches this one through the portal: it is not this page's Save.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    const then = afterSave.current;
    afterSave.current = null;
    if (saving || savingLabel || photosChecking) return;
    if (!editBottle) return saveLabelPage(then);
    setSaving(true);
    // A move names the target label and sends no label edits: the target is only read here.
    const saveLabel = labelDirty && !moving;
    const result = await catalogBottleAction({
      expressionId: moving ? moving.label.id : label.id,
      bottleId: editBottle.id,
      label: saveLabel ? labelValues : null,
      links: saveLabel ? labelLinksInput(labelLinks) : null,
      ...(saveLabel ? sectionRows() : {}),
      ttbIds: "",
      bottle: { ...bottleValues, isOpen: life.isOpen, fillPct: String(life.fillPct), dateOpened: life.isOpen ? life.dateOpened : "" },
    }).catch((): null => null);
    if (!result || !result.ok) {
      setSaving(false);
      if (result) console.warn("[rickhouse] save failed", { labelErrors: result.labelErrors, bottleErrors: result.bottleErrors });
      failed(result);
      return;
    }
    const savedBottleId = result.bottleId;
    if (savedBottleId === null) {
      setSaving(false);
      return;
    }
    // The bottle is saved either way; a photo step that failed is said on its page, not lost.
    const params = new URLSearchParams();
    // The vintage's photo is kept in a layout that is written, unless the bottle's vintage changed with this save.
    const sameVintage = !moving && String(bottleValues.releaseId ?? "") === String(editBottle.values.releaseId ?? "");
    const applied = await applyPhotoPlan(photoPlan, { expressionId: result.expressionId, bottleId: savedBottleId, vintage: sameVintage ? editBottle.vintage : null });
    if (applied.failed.includes("label")) params.set("labelPhoto", "failed");
    if (applied.failed.includes("bottle")) params.set("photos", "failed");
    if (applied.failed.includes("order")) params.set("photoOrder", "failed");
    // Save and switch: saved, so on to the tab that was clicked (the popup's sheet is told first).
    if (then) {
      popup?.saved({ labelId: result.expressionId, bottleId: savedBottleId }, { stay: true });
      then();
      return;
    }
    // In the bulk editor's popup the save is reported to it.
    if (popup) {
      popup.saved({ labelId: result.expressionId, bottleId: savedBottleId });
      return;
    }
    router.push(`/bottles/${savedBottleId}${params.size ? `?${params}` : ""}`);
    router.refresh();
  };

  // --- The page ---------------------------------------------------------------------------
  const shown = moving ? moving.label : label;
  const shownOpen = labelOpen && !moving;
  const categoryId = Number(shownOpen ? labelValues.categoryId : shown.values.categoryId);
  const group = categoryGroups[categoryId] ?? "whiskey";
  const slotFrame = categoryColor(
    (shownOpen ? labelOptionsState.categoryId?.find((option) => option.value === Number(labelValues.categoryId))?.label : shown.category) ?? "",
  );
  const open = (name: string) => (shownOpen ? labelValues[name] : shown.values[name]);

  const spread = React.useMemo(() => proofSpread(existing.releases.map((release) => release.proof), existing.bottleProofs), [existing]);
  const fields = (
    <>
    <ExpressionFields
      values={labelValues}
      onChange={(name, value) => setLabelValues((prev) => withLabelChange(prev, name, value, (next) => nameContextFor(next, categoryGroups, categoryKinds)))}
      links={labelLinks}
      onLinksChange={setLabelLinks}
      options={labelOptionsState}
      onOptionCreated={(name, option) => setLabelOptions((prev) => withOption(prev, name, option))}
      categoryGroups={categoryGroups}
      categoryKinds={categoryKinds}
      errors={errors.label}
      spread={spread}
    />
    <ExistingLabelSections
      data={existing}
      expressionId={label.id}
      brandName={label.brand}
      group={group}
      labelValues={labelValues}
      errors={errors.label}
      onEdit={() => setSectionsEdited(true)}
    />
    </>
  );

  // Delete label / Delete bottle: one confirmation bar at a time, under its zone's header.
  const [asking, setAsking] = React.useState<"label" | "bottle" | null>(null);
  const keep = () => setAsking(null);
  const labelBar = asking === "label" ? <DeleteBar target={{ kind: "label", id: label.id, bottles: label.bottles }} onKeep={keep} /> : null;
  const movePanel = move.panel ? (
    <div className="flex flex-col gap-2 border-2 border-foreground bg-card p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] font-semibold">Move this bottle to another label</p>
        <button type="button" className={ZONE_BUTTON} onClick={move.closePanel}>Close</button>
      </div>
      <LabelSearchPanel allowNew={false} onPick={(hit) => void move.pick(hit)} />
    </div>
  ) : move.note ? <p role="status" className="text-[13px] text-muted-foreground">{move.note}</p> : null;
  const bottleBar = movePanel ?? (
    asking === "bottle" && editBottle ? (
      <DeleteBar
        target={{ kind: "bottle", id: editBottle.id, title: bottleTabTitle(bottlesOfLabel.find((b) => b.id === editBottle.id) ?? { id: editBottle.id, pickName: null, barrelNumber: null, batch: null }) }}
        onKeep={keep}
      />
    ) : null
  );

  /** This bottle's own tab, for the target's strip while it moves. */
  const thisTab = bottlesOfLabel.find((b) => b.id === editBottle?.id);

  return (
    <SheetLookOnly>
      <form ref={formRef} onSubmit={submit} className="-mt-4 flex flex-col gap-5" noValidate>
        <div className="pt-2">
          <p className="font-serif text-[32px] font-semibold leading-tight">{label.brand} {label.name}</p>
        </div>
        {errors.message ? (
          <p role="alert" className="border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{errors.message}</p>
        ) : null}
        {moving ? <MoveBanner from={`${label.brand} ${label.name}`} to={`${moving.label.brand} ${moving.label.name}`} onUndo={undoMove} /> : null}
        <EditLabelZone
          label={shown}
          movingTo={moving !== null}
          open={shownOpen}
          dirty={labelDirty}
          edited={labelEdited}
          busy={savingLabel || saving}
          onEdit={openLabel}
          onCollapse={() => setLabelOpen(false)}
          onSaveAndCollapse={saveLabelOnly}
          fields={fields}
          slot={<PhotoSlot value={slotPhotos} onChange={setSlotPhotos} onCheckingChange={setPhotosChecking} newLabel={labelPage} editing bottleOpen={!labelPage} labelReadOnly={moving !== null} frame={slotFrame} />}
          slotFrame={slotFrame}
          pinnedOpen={labelPage}
          onDelete={() => setAsking("label")}
          bar={labelBar}
        />
        <EditBottleZone
          bottleId={editBottle?.id ?? null}
          labelId={shown.id}
          bottles={moving ? [...(thisTab ? [thisTab] : []), ...moving.bottles] : bottlesOfLabel}
          moving={moving !== null}
          guard={guard}
          onDelete={() => { move.closePanel(); setAsking("bottle"); }}
          onChangeLabel={() => { setAsking(null); guardLabelEdits(() => move.togglePanel()); }}
          bar={bottleBar ?? labelEditsPrompt ?? unsavedPrompt}
        >
          {editBottle ? <BottleFields
            values={{ ...bottleValues, expressionId: String(shown.id) }}
            releases={releases}
            labelVersions={labelVersions}
            labelDates={labelDates}
            onChange={(name, value) => setBottleValues((prev) => {
              const next = { ...prev, [name]: value };
              return group === "whiskey" ? withStatementAge(prev, next, name) : next;
            })}
            options={bottleOptionsState}
            onOptionCreated={(name, option) => setBottleOptions((prev) => withOption(prev, name, option))}
            errors={errors.bottle}
            suggestions={suggestions}
            omit={["expressionId"]}
            fieldGroup={group}
            categoryKind={categoryKinds[categoryId] ?? "american"}
            inheritedTequilaClass={String(open("tequilaClass") || "")}
            inheritedGinAged={Boolean(open("isAgedGin"))}
            inheritedAged={Boolean(open("isAged"))}
            inheritedGinNas={Boolean(open("isNas"))}
            openedLevel={{ value: life, onChange: setLife, error: errors.bottle.dateOpened ?? errors.bottle.fillPct }}
          /> : null}
        </EditBottleZone>
        <div className="order-first sticky top-0 z-30 -mx-1 flex flex-col-reverse gap-2 border-b border-border bg-background/95 px-1 py-2 sm:flex-row sm:items-center sm:justify-between">
          {title ? <h1 className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">{moving ? "Move and save bottle" : title}</h1> : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            {moving ? (
              <Button type="button" variant="outline" onClick={undoMove} className={BAR_BUTTON}>Cancel</Button>
            ) : popup ? (
              <Button type="button" variant="outline" onClick={popup.close} className={BAR_BUTTON}>Cancel</Button>
            ) : (
              <Button type="button" variant="outline" asChild className={BAR_BUTTON}>
                <Link href={editBottle ? `/bottles/${editBottle.id}` : `/expressions/${label.id}`}>Cancel</Link>
              </Button>
            )}
            <Button type="submit" disabled={saving || savingLabel || photosChecking} title={photosChecking ? "Waiting for the photo link to be checked" : undefined} className={BAR_BUTTON}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {moving ? "Move and save bottle" : labelPage ? "Save label" : labelEdited ? "Save label and bottle" : "Save bottle"}
            </Button>
          </div>
        </div>
      </form>
    </SheetLookOnly>
  );
}
