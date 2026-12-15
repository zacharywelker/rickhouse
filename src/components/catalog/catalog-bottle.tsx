"use client";

import { formatSize } from "@/lib/expressions/sizes";
import * as React from "react";
import { cn } from "@/lib/utils";
import { useNewLook } from "@/components/sheet/use-new-look";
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
import { SEALED } from "@/components/bottles/opened-level";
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
  searchCatalogLabelsAction,
  type CatalogHit,
  type CatalogSearch,
} from "@/app/(app)/bottles/add/actions";
import type { CatalogLabel } from "@/lib/expressions/catalog";
import { LabelSearchBox } from "./label-search-box";
import { PhotoSlot } from "@/components/photos/photo-slot";
import { bottlePhotos, inheritedPhotos, labelPhotos, layoutFor, type SlotPhoto } from "@/lib/photos/photo-slot-model";
import { saveBottlePhotoLayoutAction } from "@/app/(app)/bottles/photo-layout-actions";
import { categoryColor } from "@/lib/bottles/category-palette";

/** The first half of the page: still looking, a label chosen, or a new one being written. */
type Phase =
  | { kind: "search" }
  | { kind: "existing"; label: CatalogLabel; editing: boolean }
  | { kind: "new" };

type Staged = { file: File; url: string };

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
}: {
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
  const [query, setQuery] = React.useState("");
  const [categoryId, setCategoryId] = React.useState<number | null>(null);
  // Each answer remembers what it answered, so a slower, older one never
  // replaces a newer one, and "searching" is simply "not answered yet".
  const [answer, setAnswer] = React.useState<{ key: string; search: CatalogSearch } | null>(null);
  const [picking, setPicking] = React.useState(false);
  const searchKey = `${categoryId ?? ""}|${query}`;
  const search = answer?.search ?? null;
  const searching = phase.kind === "search" && answer?.key !== searchKey;

  React.useEffect(() => {
    if (phase.kind !== "search") return;
    const key = `${categoryId ?? ""}|${query}`;
    let superseded = false;
    const timer = window.setTimeout(async () => {
      const result = await searchCatalogLabelsAction(query, categoryId).catch(() => null);
      if (result && !superseded) setAnswer({ key, search: result });
    }, 120);
    return () => {
      superseded = true;
      window.clearTimeout(timer);
    };
  }, [query, categoryId, phase.kind]);

  // --- The label ------------------------------------------------------------
  const [labelOptionsState, setLabelOptions] = React.useState(labelOptions);
  const [labelValues, setLabelValues] = React.useState(() => initialFieldValues(LABEL_FIELDS, null));
  const [labelLinks, setLabelLinks] = React.useState<LabelLinks>(EMPTY_LINKS);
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
    setLabelValues({ ...initialLabelValues(label.values, categoryGroups), ageYearsSource: label.values.ageYearsSource === "derived" ? "derived" : "entered", originCountryManual: label.values.originCountryManual === true, originRegionManual: label.values.originRegionManual === true });
    setLabelLinks(label.links);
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
  const [bottleValues, setBottleValues] = React.useState<ReturnType<typeof initialFieldValues>>(() => ({ ...initialFieldValues(BOTTLE_FIELDS, null), ...(initialLabel?.values.alwaysSingleBarrel === true ? { isSingleBarrel: true } : {}) }));
  const [life, setLife] = React.useState(SEALED);
  const [labelPhotoFile, setLabelPhotoFile] = React.useState<File | null>(null);
  const [labelPhotoLink, setLabelPhotoLink] = React.useState("");
  const [photos, setPhotos] = React.useState<Staged[]>([]);
  const [photoLink, setPhotoLink] = React.useState("");
  // The data-sheet look keeps every photo of this page in one list: the one slot (phase 5A). A photo is for the label or for this bottle only.
  // On a chosen label the slot starts with the label's own photos, which the bottle shows too and can hide.
  const [slotPhotos, setSlotPhotos] = React.useState<SlotPhoto[]>(() => (initialLabel ? inheritedPhotos(initialLabel.photos) : []));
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
  const sheetLook = useNewLook();

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase.kind === "search" || saving || photosChecking) return;

    const writesLabel = phase.kind === "new" || phase.editing;
    const form = formRef.current;
    setSaving(true);
    const result = await catalogBottleAction({
      expressionId: phase.kind === "existing" ? phase.label.id : null,
      label: writesLabel ? labelValues : null,
      links: writesLabel
        ? {
            distilleryLinks: serializeLinks(labelLinks.distilleries),
            mashbillLinks: serializeLinks(labelLinks.mashbills),
            finishLinks: serializeLinks(labelLinks.finishes),
            ingredientLinks: JSON.stringify(labelLinks.ingredients ?? []),
          }
        : null,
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
    type Answer = { ok: boolean; imageIds?: number[] };
    const postForAnswer = (url: string, body: FormData): Promise<Answer> =>
      // A reply that is not JSON (an HTML size rejection, a gateway error) is a failed upload, not an exception: the bottle is already saved.
      fetch(url, { method: "POST", body }).then((response) => response.json() as Promise<Answer>).catch((): Answer => ({ ok: false }));
    const post = (url: string, body: FormData) => postForAnswer(url, body).then((answer) => answer.ok);
    /** A photo added on this page, as the form field the route reads: a file or a staged link. A photo the label already has is never sent. */
    const attachPhoto = (body: FormData, field: string, photo: SlotPhoto) => {
      if (photo.source.kind === "file") body.append(field, photo.source.file);
      else if (photo.source.kind === "staged") body.append("staged", photo.source.token);
    };
    if (sheetLook) {
      // The slot: each photo goes where its tag says. The label's first, one at a time and in list order, so the bottle's never
      // become the label's by default. The route makes the newest photo the label's hero unless told otherwise, so only a
      // photo the person made the hero says `hero=1`; the rest say `hero=0` (the first of them still becomes the hero of a
      // label that has none).
      for (const photo of labelPhotos(slotPhotos)) {
        const body = new FormData();
        attachPhoto(body, "photo", photo);
        body.append("hero", photo.hero ? "1" : "0");
        if (!(await post(`/api/expressions/${result.expressionId}/photo`, body))) params.set("labelPhoto", "failed");
      }
      const forBottle = bottlePhotos(slotPhotos);
      let imageIds: number[] = [];
      if (forBottle.length > 0) {
        const body = new FormData();
        for (const photo of forBottle) attachPhoto(body, "images", photo);
        // "Attach to this bottle only": the label does not also take the first one.
        body.append("bottleOnly", "1");
        const answer = await postForAnswer(`/api/bottles/${savedBottleId}/images`, body);
        photosFailed = !answer.ok;
        imageIds = answer.imageIds ?? [];
      }
      // On a chosen label the person may have hidden some of its photos or put one first. That is saved once, and only when something
      // changed: a bottle left as it was keeps the default order (its own photos, then the label's).
      if (phase.kind === "existing") {
        const layout = layoutFor(slotPhotos, imageIds, phase.label.photos.map((labelPhoto) => labelPhoto.id));
        if (layout && !(await saveBottlePhotoLayoutAction(savedBottleId, layout.order, layout.hidden.map((id) => ({ kind: "label" as const, id })))).ok) params.set("photoOrder", "failed");
      }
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

  return (
    <>
    {title && !sheetLook ? (
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="page-title">{title}</h1>
        {note}
      </div>
    ) : null}
    <form ref={formRef} onSubmit={submit} className={cn("flex flex-col", sheetLook ? "-mt-4 gap-5" : "gap-8")} noValidate>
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

      {errors.message ? (
        <p role="alert" className="border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errors.message}
        </p>
      ) : null}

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
          <Button type="submit" disabled={saving || photosChecking} title={photosChecking ? "Waiting for the photo link to be checked" : undefined} className={sheetLook ? BAR_BUTTON : undefined}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {phase.kind === "new" ? "Save label and bottle" : "Save bottle"}
          </Button>
        ) : null}
        </div>
      </div>
    </form>
    </>
  );
}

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
}: {
  sheet?: boolean;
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
          <span className="ml-auto flex flex-wrap gap-1.5">
            <button type="button" className={buttonChip} onClick={editing ? onStopEditing : onEdit}>{editing ? "Keep the label as it was" : "Edit label details"}</button>
            <button type="button" className={buttonChip} onClick={onChange}>Choose another</button>
          </span>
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
        <p className="py-[7px] text-[12px] text-muted-foreground">
          {editing
            ? "Changes here are saved to the label with this bottle, and reach every bottle of it. "
            : label.bottles === 0
              ? "None of this label on your shelf yet. "
              : `You have ${label.bottles === 1 ? "1 bottle" : `${label.bottles} bottles`} of this. `}
          <Link href={`/expressions/${label.id}`} className="text-foreground underline underline-offset-2 hover:no-underline" target="_blank">Open the label</Link>
        </p>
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
