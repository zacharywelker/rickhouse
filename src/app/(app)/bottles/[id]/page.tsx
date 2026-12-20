import { AddPhotoDialog } from "@/components/field-guide/add-photo-dialog";
import { GuidePhotoManager } from "@/components/field-guide/photo-manager";
import { comparisonAge } from "@/lib/field-guide/model";
import { GuideFactComparison } from "@/components/field-guide/fact-comparison";
import { GuideComparisonSection } from "@/components/field-guide/comparison";
import { GuideSelectionProvider } from "@/components/field-guide/selection";
import { defaultTarget, toCompare } from "@/lib/field-guide/comparison-rows";
import "@/components/field-guide/field-guide.css";
import { GuideGallery } from "@/components/field-guide/gallery";
import { GuideOrigins, GuideComposition } from "@/components/field-guide/composition";
import { canLogTasting } from "@/lib/journal/loggable";
import { JournalPane } from "@/components/field-guide/journal-pane";
import { journalHref } from "@/lib/journal/url";
import { TapNote } from "@/components/field-guide/tap-note";
import { overriddenFacts } from "@/lib/field-guide/overrides";
import { displayedAge } from "@/lib/field-guide/age-presentation";
import { bottleSelection } from "@/lib/field-guide/selection";
import { summarizeOpinion } from "@/lib/field-guide/model";
import { Fragment } from "react";
import { fieldGuideFinishNames, fieldGuideFocus, fieldGuideOpinion, fieldGuideShelf, siblingBottles } from "@/lib/field-guide/store";
import { BottleSwitcher } from "@/components/field-guide/bottle-switcher";
import { bottleLabels, switcherItems } from "@/lib/field-guide/bottle-names";
import { STRENGTH_TIER_LABELS, peatKindFor, strengthTier } from "@/lib/expressions/rules";
import { formatSize } from "@/lib/expressions/sizes";
import type { Metadata } from "next";
import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { BottleImages } from "@/components/expressions/bottle-images";
import { bottlePhotosFor } from "@/lib/bottles/photo-layout-store";
import { BottleGroups } from "@/components/bottles/bottle-groups";
import { BottleStamps, StampDesignations, type StampSpec } from "@/components/bottles/bottle-stamp";
import { DeleteBottleButton } from "@/components/bottles/delete-bottle-button";
import { FavoriteToggle } from "@/components/bottles/favorite-toggle";
import { FillControl } from "@/components/bottles/fill-control";
import { FillNudgeProvider } from "@/components/bottles/fill-nudge";
import { CharLevelSpec, Spec } from "@/components/expressions/label-specs";
import { ColaApprovals } from "@/components/expressions/cola-approvals";
import { categoryTextClass } from "@/lib/bottles/category-color";
import { categoryKindsById, expressionLinks, getBottle } from "@/lib/expressions/queries";
import { allGroupOptions, groupsForBottle } from "@/lib/groups/queries";
import { requireSession } from "@/lib/auth";
import { nameWithYears } from "@/lib/other-names";
import { expressionOtherNames } from "@/lib/other-names-store";
import { releaseLabel } from "@/lib/releases";
import { releaseById } from "@/lib/releases-store";
import { getCurrency } from "@/lib/preferences";
import { colaLookupEnabled, colasForExpression, distilleriesByPermit } from "@/lib/cola/store";
import { describeMarkup, markup } from "@/lib/bottles/markup";
import { seededRandom } from "@/lib/seeded-random";
import { TAPE_FONTS } from "@/lib/tape-fonts";
import { releaseUnit } from "@/lib/bottles/terminology";
import { isAgaveKind, whiskeyCategoryGrains, CALVADOS_APPELLATION_LABELS, calvadosTotals, MEZCAL_FLAVOR_METHOD_LABELS, MEZCAL_PRODUCTION_LABELS, soleraText, type CalvadosAppellation, type MezcalProduction } from "@/lib/expressions/spirit-details";
import { isGinKind } from "@/lib/expressions/gin-details";
import { whiskeyAge } from "@/lib/expressions/whiskey-age";
import { cn, formatMoney, formatNumeric, humanise, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const [{ id }, user] = await Promise.all([params, requireSession()]);
  const row = Number.isInteger(Number(id)) ? await getBottle(Number(id), user.id) : null;
  return { title: row ? `${row.brand.name} ${row.expression.name}` : "Bottle" };
}

export default async function BottlePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ photos?: string; labelPhoto?: string; photoOrder?: string }>;
}) {
  const [{ id }, { photos, labelPhoto, photoOrder }] = await Promise.all([params, searchParams]);
  const bottleId = Number(id);
  if (!Number.isInteger(bottleId)) notFound();

  const user = await requireSession();
  const currency = await getCurrency();
  // Someone else's bottle is simply not found.
  const row = await getBottle(bottleId, user.id);
  if (!row) notFound();

  const [photoLayout, links, memberOf, allGroups, colas] = await Promise.all([
    bottlePhotosFor(bottleId, user.id),
    expressionLinks(row.expression.id),
    groupsForBottle(bottleId),
    allGroupOptions(user.id),
    colasForExpression(row.expression.id, user.id),
  ]);

  const distilleryMatches = await distilleriesByPermit(
    user.id,
    colas.map((cola) => cola.permitNumber),
  );

  // The older name of the label this bottle was sold under, if one was chosen.
  const version =
    row.bottle.expressionNameId === null
      ? null
      : ((await expressionOtherNames(row.expression.id)).find((name) => name.id === row.bottle.expressionNameId) ?? null);

  // The vintage this bottle is, if one was chosen. Its proof, age and
  // MSRP sit between the bottle's own and the label's, as in bottle_list.
  const release = row.bottle.releaseId === null ? null : await releaseById(row.bottle.releaseId, user.id);
  const releaseHasAge =
    release !== null &&
    (release.ageYears !== null || release.ageMonths !== null || release.ageDays !== null || release.ageStatement !== null);
  const ageSource = releaseHasAge ? release : row.expression;

  // The hero is the first photo in the bottle's order, which is what its card shows: its own photos, then its vintage's, then its
  // label's, unless the person chose another order. A photo hidden for this bottle is never the hero.
  const shownPhotos = photoLayout?.shown ?? [];
  const hiddenPhotos = photoLayout?.hidden ?? [];
  const e = row.expression;
  const b = row.bottle;
  const group = row.category.fieldGroup;
  const categoryKinds = await categoryKindsById();
  const kind = categoryKinds[row.category.id] ?? "other";
  const releaseUnitName = releaseUnit(group, kind);
  const releaseUnitTitle = releaseUnitName[0]!.toUpperCase() + releaseUnitName.slice(1);
  const proof = group === "amaro" || group === "liqueur" ? e.proof : b.proof ?? release?.proof ?? e.proof;
  // Worked out from this bottle's own proof, which can differ from its label's.
  const tier = strengthTier(group, proof);
  const msrp = release?.msrp ?? e.msrp;
  const batch = ["vodka", "amaro", "liqueur"].includes(group) ? null : release ? releaseLabel(release) : b.batch;
  const paidVsMsrp = markup(b.pricePaid, msrp);
  // A bottle goes by its label's dates unless it has its own.
  const filledOn = b.barrelFilledOn ?? e.barrelFilledOn;
  const bottledOn = b.bottledOn ?? e.bottledOn;

  // The bottle's own age where it has one, then the release's or the label's
  // — the same inheritance as bottle_list.
  const bottleHasAge = b.ageYears !== null || b.ageMonths !== null || b.ageDays !== null || b.ageStatement !== null;
  const ageFacts = group === "amaro" || group === "liqueur" ? e : bottleHasAge ? b : ageSource;
  const whiskeyAgeInfo = group === "whiskey" ? whiskeyAge({ ...ageFacts, isStraight: e.isStraight, isNas: e.isNas, isBottledInBond: e.isBottledInBond }, kind) : null;
  const whiskeyFlags = { isStraight: e.isStraight, isNas: e.isNas, isBottledInBond: e.isBottledInBond };
  const bottleDesignations = [b.tequilaClass ?? e.tequilaClass, b.brandyGrade ?? e.brandyGrade, b.ginIsNas ?? e.isNas] as const;
  const age = group === "vodka" || ((group === "amaro" || group === "liqueur" || group === "rum") && !e.isAged) ? null : isGinKind(kind) && !e.isAgedGin ? null : displayedAge(group, ageFacts, kind, ...bottleDesignations, isGinKind(kind), whiskeyFlags);
  // What this bottle would show if it overrode nothing: the vintage's or label's age and the label's designations.
  const inheritedAge = displayedAge(group, ageSource, kind, e.tequilaClass, e.brandyGrade, e.isNas, isGinKind(kind), whiskeyFlags);

  // The pen this bottle's entry was "filled in" with — one hand for the
  // whole page, not a different marker per field.
  const handFont = TAPE_FONTS[Math.floor(seededRandom(bottleId)() * TAPE_FONTS.length)]?.className;

  // A fact is marked when this bottle's own value differs from what it would inherit (vintage, then label); facts that
  // only exist on a bottle always are.
  const ownsFacts = !["vodka", "amaro", "liqueur"].includes(group);
  const marks = overriddenFacts({
    proof: { bottle: ownsFacts ? b.proof : null, inherited: release?.proof ?? e.proof },
    size: { bottle: b.sizeMl, inherited: e.sizeMl },
    age: { bottle: ownsFacts ? displayedAge(group, bottleHasAge ? b : ageSource, kind, ...bottleDesignations, isGinKind(kind), whiskeyFlags) : null, inherited: inheritedAge },
    batch: { bottle: release ? null : batch, inherited: null },
    barrel: { bottle: b.barrelNumber, inherited: null },
    pick: { bottle: b.pickName, inherited: null },
    picker: { bottle: b.pickedBy, inherited: null },
    warehouse: { bottle: b.warehouse, inherited: null },
    rickFloor: { bottle: b.rickFloor, inherited: null },
    bottledOn: { bottle: b.bottledOn, inherited: null },
    filledOn: { bottle: b.barrelFilledOn, inherited: null },
  });
  const m = (fact: Parameters<typeof marks.has>[0], node: React.ReactNode) =>
    marks.has(fact) ? <TapNote mark note="Only this bottle. Other bottles of this label can differ.">{node}</TapNote> : node;
  const selection = ownsFacts && (!isGinKind(kind) || e.isAgedGin) && (group !== "rum" || e.isAged) ? bottleSelection(b, e) : null;

  const stamps: StampSpec[] = [
    { kind: "bottled-in-bond", ownerId: e.id, active: kind === "american" && e.isBottledInBond },
    { kind: "cask-strength", ownerId: e.id, active: !["vodka", "amaro", "liqueur"].includes(group) && !isAgaveKind(kind) && !isGinKind(kind) && e.isCaskStrength, detail: proof ? `${formatNumeric(proof)}°` : undefined },
    { kind: "straight", ownerId: e.id, active: kind === "american" && e.isStraight },
    { kind: "nas", ownerId: e.id, active: group === "whiskey" ? e.isNas : isGinKind(kind) ? e.isAgedGin && (b.ginIsNas ?? e.isNas) : (group === "amaro" || group === "liqueur" || group === "rum") && e.isAged && e.isNas },
    {
      kind: "single-barrel",
      ownerId: bottleId,
      active: (b.isSingleBarrel || e.alwaysSingleBarrel) && !["vodka", "amaro", "liqueur"].includes(group) && (!isGinKind(kind) || e.isAgedGin) && (group !== "rum" || e.isAged),
      detail: b.barrelNumber ? `No. ${b.barrelNumber}` : undefined,
      unit: releaseUnitName,
    },
    {
      kind: "private-selection",
      ownerId: bottleId,
      active: b.isSingleBarrelPick && !["vodka", "amaro", "liqueur"].includes(group) && (!isGinKind(kind) || e.isAgedGin) && (group !== "rum" || e.isAged),
      detail: b.pickedBy ? `Picked by ${b.pickedBy}` : undefined,
    },
  ];

  const [guideShelf, opinion, focusRow, finishNames] = await Promise.all([fieldGuideShelf(user.id), fieldGuideOpinion(user.id, e.id, selection ? undefined : b, e.alwaysSingleBarrel), fieldGuideFocus(user.id, bottleId), fieldGuideFinishNames(user.id)]);
  // This bottle in the same shape as the shelf, so it can be compared even when it is finished.
  if (!focusRow) notFound();
  const focus = toCompare(focusRow);
  const pickNames = Object.fromEntries([...links.finishes.map((f) => [`finish:${f.id}`, f.name]), ...links.ingredients.map((i) => [`ingredient:${i.id}`, i.name])]);
  // Every tasting of the label when the pane has a Label | selection switch; otherwise whatever the existing scope rules pick.
  const paneTastings = opinion.notes.map((n) => ({ ...n, rating: n.rating === null ? null : Number(n.rating) }));
  const yourRating = summarizeOpinion(opinion.notes.filter((n) => n.bottleId === bottleId)).average;
  const labels = bottleLabels(await siblingBottles(user.id, e.id), new Date().toISOString().slice(0, 10));
  const switcher = labels.some((l) => l.id === bottleId) ? switcherItems(labels, bottleId) : null;
  const guidePhotos = shownPhotos.map((p) => ({ key: `${p.ref.kind}:${p.ref.id}`, filePath: p.filePath, thumbPath: p.thumbPath, isCutout: p.isCutout, caption: p.caption }));

  return (
    <GuideSelectionProvider defaultTarget={defaultTarget(focus)}><FillNudgeProvider><div className="field-guide">
      <BottleStamps stamps={stamps} />
      <div className="fg-topbar"><p><Link href="/bottles">Collection</Link> · <span className={categoryTextClass(group)}>{row.category.name}</span></p>{switcher ? <BottleSwitcher items={switcher.visible} more={switcher.more} selectedId={bottleId} /> : null}<div className="fg-actions">
        <Button variant="outline" asChild><Link href={`/bottles/${bottleId}/edit`}>Edit</Link></Button>
        <Button variant="outline" asChild><Link href={`/bottles/new?duplicate=${bottleId}`}>Duplicate</Link></Button>
        <DeleteBottleButton bottleId={bottleId} name={`${row.brand.name} ${e.name}`} />
      </div></div>
      {labelPhoto === "failed" ? <p role="alert" className="text-sm text-destructive">The label photo could not be uploaded. <Link className="underline" href={`/expressions/${e.id}`}>Open the label</Link> to try again.</p> : null}
      {photoOrder === "failed" ? <p role="alert" className="text-sm text-destructive">The bottle saved, but its photo order was not kept. Set it again in Manage photos below.</p> : null}
      <div className="fg-layout"><div className="fg-main">
        <div className="fg-identity"><GuideGallery photos={guidePhotos} category={row.category.name} title={`${row.brand.name} ${e.name}`}><AddPhotoDialog bottleId={bottleId} expressionId={e.id} initialError={photos === "failed" ? "The bottle saved, but its photos did not upload." : null} trigger={<Button type="button" variant="outline" size="sm">Add photo</Button>} /><GuidePhotoManager defaultOpen={photoOrder === "failed"}><BottleImages bottleId={bottleId} shown={shownPhotos} hidden={hiddenPhotos} initialError={photos === "failed" ? "The bottle saved, but its photos did not upload. Add them again here." : null} /></GuidePhotoManager></GuideGallery><header className="fg-identity-copy">
          <p className="fg-brand"><Link href={`/brands/${row.brand.slug}` as Route}>{row.brand.name}</Link></p>
          <div className="flex items-center gap-2"><h1><Link href={`/expressions/${e.id}`}>{e.name}</Link></h1><FavoriteToggle bottleId={bottleId} isFavorite={b.isFavorite} /></div>
          {b.pickedBy ? <p className="fg-private">{m("picker", b.pickedBy)}</p> : null}
          {b.pickName ? <p className="fg-identity-detail">{m("pick", b.pickName)}</p> : null}
          <p className="fg-identity-detail">{[
            b.barrelNumber ? m("barrel", `${releaseUnitTitle} ${b.barrelNumber}`) : null,
            batch ? m("batch", batch) : null,
            b.warehouse ? m("warehouse", `Warehouse ${b.warehouse}`) : null,
            b.rickFloor ? m("rickFloor", `Rick / floor ${b.rickFloor}`) : null,
          ].filter(Boolean).map((bit, i) => <Fragment key={i}>{i > 0 ? " · " : null}{bit}</Fragment>)}</p>
          {version ? <p className="fg-identity-detail">Sold as {nameWithYears(version)}</p> : null}
          <p className="fg-category"><span className={categoryTextClass(group)}>{row.category.name}</span>{selection ? ` · ${selection}` : ""}</p>
          <div className="fg-specs">{proof !== null ? <><GuideFactComparison shelf={guideShelf} bottleId={bottleId} proof={proof} />{marks.has("proof") ? <TapNote mark note="Only this bottle. Other bottles of this label can differ.">{null}</TapNote> : null}</> : null}{proof !== null ? <span>{formatNumeric(String(Number(proof) / 2))}% ABV</span> : null}<span>{m("size", formatSize(b.sizeMl ?? e.sizeMl))}</span><span>{yourRating === null ? "—" : `${yourRating.toFixed(1)}/10`} <small className="fg-muted">Your rating</small></span></div>
          {stamps[0]?.active ? <div className="fg-specs"><GuideFactComparison shelf={guideShelf} bottleId={bottleId} bond /></div> : null}
          <StampDesignations stamps={stamps.filter((stamp) => stamp.kind !== "bottled-in-bond")} />
          <GuideOrigins links={links} />
        </header></div>
        <GuideComposition links={links} shelf={guideShelf} bottleId={bottleId} focus={focus} fieldGroup={group} showAge={group !== "vodka" && (group !== "gin" || e.isAgedGin) && (!["rum", "amaro", "liqueur"].includes(group) || e.isAged)} showFinishes={group !== "vodka" && (group !== "gin" || e.isAgedGin) && (!["rum", "amaro", "liqueur"].includes(group) || e.isAged)} ageComparison={comparisonAge({ ...ageFacts, isStraight: e.isStraight, isNas: group === "gin" ? b.ginIsNas ?? e.isNas : e.isNas, isBottledInBond: e.isBottledInBond }, kind, group)} ingredientsLabel={group === "rum" ? "Bases" : group === "agave" ? "Magueys" : "Ingredients"} age={<>{m("age", age || "Not recorded")}{whiskeyAgeInfo?.inferred ? <p className="fg-muted">Inferred minimum · {whiskeyAgeInfo.explanation}</p> : null}</>} />
        <GuideComparisonSection focus={focus} shelf={guideShelf} focusName={`${row.brand.name} ${e.name}${b.barrelNumber ? ` · ${releaseUnitTitle} ${b.barrelNumber}` : ""}`} finishNames={finishNames} pickNames={pickNames} currency={currency} />
        <section className="fg-visible-details" aria-labelledby="guide-details"><h2 id="guide-details">Details</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 py-2 sm:grid-cols-3">
            {tier ? <Spec label="Strength" value={STRENGTH_TIER_LABELS[tier]} /> : null}
            {isGinKind(kind) ? <Spec label="Aged" value={e.isAgedGin ? "Yes" : "No"} /> : null}
            {kind === "gin" ? <Spec label="Style" value={e.ginStyle} /> : null}
            {group === "amaro" ? <Spec label="Style" value={e.amaroStyle} /> : null}
            {group === "amaro" || group === "liqueur" || group === "rum" ? <Spec label="Aged" value={e.isAged ? "Yes" : null} /> : null}
            {group === "rum" && e.isSolera ? <Spec label="Solera" value={soleraText(e.soleraLowYears, e.soleraHighYears)} /> : null}
            {kind === "calvados" && e.calvadosAppellation ? <Spec label="Appellation" value={CALVADOS_APPELLATION_LABELS[e.calvadosAppellation as CalvadosAppellation] ?? e.calvadosAppellation} /> : null}
            {(kind === "armagnac" || kind === "calvados") && e.brandyGrade === "Millésime" && e.brandyVintageYear ? <Spec label="Vintage year" value={String(e.brandyVintageYear)} /> : null}
            {kind === "calvados" && calvadosTotals(links.ingredients).apples !== null ? <Spec label="Apples (total)" value={`${calvadosTotals(links.ingredients).apples}%`} /> : null}
            {kind === "mezcal" && e.mezcalProduction ? <Spec label="Production" value={MEZCAL_PRODUCTION_LABELS[e.mezcalProduction as MezcalProduction] ?? e.mezcalProduction} /> : null}
            {kind === "mezcal" && e.mezcalFlavorMethod ? <Spec label="Flavor" value={MEZCAL_FLAVOR_METHOD_LABELS[e.mezcalFlavorMethod as keyof typeof MEZCAL_FLAVOR_METHOD_LABELS] ?? e.mezcalFlavorMethod} /> : null}
            {kind === "pisco" && e.isMostoVerde ? <Spec label="Style" value="Mosto Verde" /> : null}
            {group === "liqueur" && ["liqueur", "chocolate-liqueur", "cream-liqueur"].includes(kind) ? <Spec label="Dairy" value={e.dairyStatus === "unknown" ? null : e.dairyStatus} /> : null}
            {peatKindFor({ kind, slug: row.category.slug }) && e.peatStatus !== "unknown" ? <Spec label="Peat" value={e.peatStatus} /> : null}
            {!(["vodka", "amaro", "liqueur"].includes(group)) ? <Spec
              label={release ? "Vintage" : "Batch"}
              value={
                release ? (
                  <Link href={`/expressions/${e.id}/vintages/${release.id}` as Route} className="text-primary hover:underline">
                    {batch}
                  </Link>
                ) : (
                  m("batch", batch)
                )
              }
            /> : null}
            <Spec label="UPC" value={e.upc} />
            {group === "whiskey" ? <Spec label="Cooperage" value={row.cooperage} /> : null}
          </dl>
          {group !== "whiskey" ? <CharLevelSpec value={e.charLevel} /> : null}

          <div className="border-t border-border pt-6">
            <BottleGroups bottleId={bottleId} memberOf={memberOf} allGroups={allGroups} />
            {row.bottle.notes ? null : <Link href={`/bottles/${bottleId}/edit`} className="fg-chip mt-2">+ Note</Link>}
          </div>

          <div className="flex flex-col gap-4 border-t border-border pt-6">
            {group === "whiskey" && whiskeyCategoryGrains(row.category.slug) ? <dl><Spec label="Category grains" value={whiskeyCategoryGrains(row.category.slug)} /></dl> : null}
            {!(["vodka", "amaro", "liqueur"].includes(group)) && (group !== "gin" || e.isAgedGin) && (group !== "rum" || e.isAged) && (!isAgaveKind(kind) && !isGinKind(kind) && (filledOn || bottledOn)) ? (
              <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-3">
                {!isAgaveKind(kind) && !isGinKind(kind) ? <Spec label="Filled" value={filledOn ? m("filledOn", formatDate(filledOn)) : null} /> : null}
                {!isAgaveKind(kind) && !isGinKind(kind) ? <Spec label="Bottled" value={bottledOn ? m("bottledOn", formatDate(bottledOn)) : null} /> : null}
              </dl>
            ) : null}
            {e.stillType ? (
              <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-3">
                <Spec label="Still" value={humanise(e.stillType)} />
              </dl>
            ) : null}
            {group === "rum" ? (
              <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-3">
                <Spec label="Marque" value={e.marque} />
                <Spec label="Esters" value={e.esterGl ? `${Number(e.esterGl)} g/hLAA` : null} />
                <Spec label="Added sugar" value={e.sugarGPerL ? `${Number(e.sugarGPerL)} g/L` : null} />
              </dl>
            ) : null}
            {group === "agave" ? (
              <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-3">
                <Spec label="Cooking" value={humanise(e.cookingMethod)} />
                <Spec label="Extraction" value={humanise(e.extraction)} />
              </dl>
            ) : null}
          </div>

          {e.description || row.bottle.notes ? (
            <div className="flex flex-col gap-3 border-t border-border pt-6">
              {e.description ? <p className="text-sm">{e.description}</p> : null}
              {row.bottle.notes ? <p className={cn("text-lg text-accent", handFont)}>{row.bottle.notes}</p> : null}
            </div>
          ) : null}

          <ColaApprovals
            mode="bottle"
            className="border-t border-border pt-6"
            bottleId={bottleId}
            colas={colas}
            lookupEnabled={colaLookupEnabled()}
            distilleryMatches={distilleryMatches}
          />


        </section>

      </div><aside className="fg-sidebar">
        <section className="fg-ownership"><h2>Your bottle</h2>
          <FillControl key={bottleId} bottleId={bottleId} fillPct={b.fillPct} fieldGroup={group} isOpen={b.isOpen} status={b.status} dateOpened={b.dateOpened} dateKilled={b.dateKilled} compact />
          <div className="fg-paid"><strong>{b.pricePaid !== null ? formatMoney(b.pricePaid, currency) : "Not recorded"}</strong></div>
          <p className="fg-muted">MSRP {msrp !== null ? formatMoney(msrp, currency) : "not recorded"}{paidVsMsrp ? ` · ${describeMarkup(paidVsMsrp, currency)}` : ""}</p>
          <dl className="fg-purchase"><div><dt>From</dt><dd>{row.store ? <Link href={`/stores/${row.store.slug}` as Route}>{row.store.name}</Link> : "Not recorded"}</dd></div><div><dt>Acquired</dt><dd>{b.dateAcquired ? formatDate(b.dateAcquired) : "Not recorded"}</dd></div><div><dt>How</dt><dd>{humanise(b.acquisition)}</dd></div><div><dt>Lives</dt><dd>{b.location || "Not recorded"}</dd></div></dl>
        </section>
        <JournalPane bottleId={bottleId} label={`${row.brand.name} ${e.name}`} selection={selection} tastings={paneTastings} logHref={canLogTasting(b.status) ? journalHref({ pour: bottleId }) : null} />
      </aside></div>
    </div></FillNudgeProvider></GuideSelectionProvider>
  );
}
