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
import type { OpenedLevelValue } from "@/components/bottles/opened-level";
import { BOTTLE_FIELDS } from "@/lib/expressions/bottle-fields";
import { nameContextFor, type CategoryKind, type LabelDates } from "@/lib/expressions/rules";
import { withStatementAge } from "@/lib/expressions/whiskey-age";
import { withOption } from "@/lib/forms/values";
import { categoryColor } from "@/lib/bottles/category-palette";
import type { BottleSuggestions } from "@/lib/bottles/suggestions";
import type { TabBottle } from "@/lib/bottles/tab-title";
import { applyPhotoPlan } from "@/lib/photos/apply-plan";
import { planPhotoSave, type SlotPhoto, type VintageCarry } from "@/lib/photos/photo-slot-model";
import type { CatalogLabel } from "@/lib/expressions/catalog";
import type { FieldGroup } from "@/db/schema";
import type { Option } from "@/lib/admin/types";
import { catalogBottleAction, catalogLabelAction } from "@/app/(app)/bottles/add/actions";
import { EditBottleZone } from "./edit-bottle-zone";
import { EditLabelZone } from "./edit-label-zone";
import { BAR_BUTTON } from "./styles";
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
  /** The label's bottles, this one included, for the tab strip. */
  bottlesOfLabel: TabBottle[];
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
  labelDates,
  title,
  editBottle,
}: {
  title?: string;
  labelOptions: Record<string, Option[]>;
  bottleOptions: Record<string, Option[]>;
  categoryGroups: Record<number, FieldGroup>;
  categoryKinds: Record<number, CategoryKind>;
  initialLabel: CatalogLabel;
  suggestions: BottleSuggestions;
  releases: Record<number, Array<{ value: string; label: string }>>;
  labelDates: Record<number, LabelDates>;
  editBottle: EditBottle;
}) {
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
  const [labelOpen, setLabelOpen] = React.useState(false);
  const [labelOptionsState, setLabelOptions] = React.useState(labelOptions);
  const [labelValues, setLabelValues] = React.useState(() => initialFieldValues(LABEL_FIELDS, null));
  const [labelLinks, setLabelLinks] = React.useState<LabelLinks>({ distilleries: [], mashbills: [], finishes: [], ingredients: [] });
  // What the open label was when it was opened, to tell whether it has unsaved edits.
  const [labelBaseline, setLabelBaseline] = React.useState<string | null>(null);

  const openLabel = () => {
    const values = {
      ...initialLabelValues(label.values, categoryGroups),
      ageYearsSource: label.values.ageYearsSource === "derived" ? "derived" : "entered",
      originCountryManual: label.values.originCountryManual === true,
      originRegionManual: label.values.originRegionManual === true,
    };
    setLabelValues(values);
    setLabelLinks(label.links);
    setLabelBaseline(labelKey(values, label.links));
    setLabelOpen(true);
  };
  const labelDirty = labelOpen && labelBaseline !== null && labelKey(labelValues, labelLinks) !== labelBaseline;

  // --- The bottle ------------------------------------------------------------------
  const [bottleOptionsState, setBottleOptions] = React.useState(bottleOptions);
  const [bottleValues, setBottleValues] = React.useState<ReturnType<typeof initialFieldValues>>(() => ({
    ...initialFieldValues(BOTTLE_FIELDS, editBottle.values),
    ageYearsSource: editBottle.values.ageYearsSource === "derived" ? "derived" : "entered",
  }));
  const [life, setLife] = React.useState(editBottle.life);

  // --- Photos: the plan is against the photos as the slot started, so changing nothing plans nothing ---------------
  const [slotPhotos, setSlotPhotos] = React.useState(editBottle.photos);
  const [photosChecking, setPhotosChecking] = React.useState(false);
  const photoPlan = React.useMemo(
    () => planPhotoSave(editBottle.photos, slotPhotos, { newLabel: false, editing: true, bottleOpen: true }),
    [editBottle.photos, slotPhotos],
  );
  const labelPhotosChanged = photoPlan.uploadToLabel.length > 0 || photoPlan.removeLabelPhotoIds.length > 0 || photoPlan.labelToBottle.length > 0 || photoPlan.bottleToLabel.length > 0;
  const labelEdited = labelDirty || labelPhotosChanged;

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
  const saveLabelOnly = async () => {
    if (saving || savingLabel) return;
    setSavingLabel(true);
    const result = await catalogBottleAction({ expressionId: label.id, label: labelValues, links: labelLinksInput(labelLinks), ttbIds: "", bottle: null }).catch((): null => null);
    if (!result || !result.ok) {
      setSavingLabel(false);
      failed(result ? { labelErrors: result.labelErrors, bottleErrors: {}, error: result.error } : null);
      return;
    }
    // The summary shows the label as it is now stored.
    const fresh = await catalogLabelAction(label.id).catch((): null => null);
    setSavingLabel(false);
    setErrors(NO_ERRORS);
    setLabelBaseline(null);
    if (fresh) setLabel(fresh);
    setLabelOpen(false);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || savingLabel || photosChecking) return;
    setSaving(true);
    const result = await catalogBottleAction({
      expressionId: label.id,
      bottleId: editBottle.id,
      label: labelDirty ? labelValues : null,
      links: labelDirty ? labelLinksInput(labelLinks) : null,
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
    const sameVintage = String(bottleValues.releaseId ?? "") === String(editBottle.values.releaseId ?? "");
    const applied = await applyPhotoPlan(photoPlan, { expressionId: result.expressionId, bottleId: savedBottleId, vintage: sameVintage ? editBottle.vintage : null });
    if (applied.failed.includes("label")) params.set("labelPhoto", "failed");
    if (applied.failed.includes("bottle")) params.set("photos", "failed");
    if (applied.failed.includes("order")) params.set("photoOrder", "failed");
    // In the bulk editor's popup the save is reported to it.
    if (popup) {
      popup.saved({ labelId: result.expressionId, bottleId: savedBottleId });
      return;
    }
    router.push(`/bottles/${savedBottleId}${params.size ? `?${params}` : ""}`);
    router.refresh();
  };

  // --- The page ---------------------------------------------------------------------------
  const categoryId = Number(labelOpen ? labelValues.categoryId : label.values.categoryId);
  const group = categoryGroups[categoryId] ?? "whiskey";
  const slotFrame = categoryColor(
    (labelOpen ? labelOptionsState.categoryId?.find((option) => option.value === Number(labelValues.categoryId))?.label : label.category) ?? "",
  );
  const open = (name: string) => (labelOpen ? labelValues[name] : label.values[name]);

  const fields = (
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
    />
  );

  return (
    <SheetLookOnly>
      <form ref={formRef} onSubmit={submit} className="-mt-4 flex flex-col gap-5" noValidate>
        <div className="pt-2">
          <p className="font-serif text-[32px] font-semibold leading-tight">{label.brand} {label.name}</p>
        </div>
        {errors.message ? (
          <p role="alert" className="border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{errors.message}</p>
        ) : null}
        <EditLabelZone
          label={label}
          open={labelOpen}
          dirty={labelDirty}
          edited={labelEdited}
          busy={savingLabel || saving}
          onEdit={openLabel}
          onCollapse={() => setLabelOpen(false)}
          onSaveAndCollapse={saveLabelOnly}
          fields={fields}
          slot={<PhotoSlot value={slotPhotos} onChange={setSlotPhotos} onCheckingChange={setPhotosChecking} newLabel={false} editing bottleOpen frame={slotFrame} />}
          slotFrame={slotFrame}
        />
        <EditBottleZone bottleId={editBottle.id} labelId={label.id} bottles={editBottle.bottlesOfLabel}>
          <BottleFields
            values={{ ...bottleValues, expressionId: String(label.id) }}
            releases={releases}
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
          />
        </EditBottleZone>
        <div className="order-first sticky top-0 z-30 -mx-1 flex flex-col-reverse gap-2 border-b border-border bg-background/95 px-1 py-2 sm:flex-row sm:items-center sm:justify-between">
          {title ? <h1 className="text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground">{title}</h1> : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            {popup ? (
              <Button type="button" variant="outline" onClick={popup.close} className={BAR_BUTTON}>Cancel</Button>
            ) : (
              <Button type="button" variant="outline" asChild className={BAR_BUTTON}>
                <Link href={`/bottles/${editBottle.id}`}>Cancel</Link>
              </Button>
            )}
            <Button type="submit" disabled={saving || savingLabel || photosChecking} title={photosChecking ? "Waiting for the photo link to be checked" : undefined} className={BAR_BUTTON}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {labelEdited ? "Save label and bottle" : "Save bottle"}
            </Button>
          </div>
        </div>
      </form>
    </SheetLookOnly>
  );
}
