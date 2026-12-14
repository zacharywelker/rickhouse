import { GuideFactComparison } from "@/components/field-guide/connections";
import "@/components/field-guide/field-guide.css";
import { GuideGallery } from "@/components/field-guide/gallery";
import { GuideOrigins, GuideComposition, GuidePinnedConnections, GuideSelectionProvider } from "@/components/field-guide/composition";
import { GuideOpinion } from "@/components/field-guide/opinion";
import { fieldGuideShelf } from "@/lib/field-guide/store";
import { ingredientHref } from "@/lib/expressions/ingredient-rules";
import { formatSize } from "@/lib/expressions/sizes";
import type { Metadata } from "next";
import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { BottleStamps, StampDesignations, type StampSpec } from "@/components/bottles/bottle-stamp";
import { FillGauge } from "@/components/bottles/fill-gauge";
import { isSealedBottle } from "@/lib/bottles/terminology";
import { StatusMark } from "@/components/bottles/status-mark";
import { ColaApprovals } from "@/components/expressions/cola-approvals";
import { NoteWhen, pourNote } from "@/components/expressions/note-when";
import { DeleteExpressionButton } from "@/components/expressions/delete-expression-button";
import { LabelGallery } from "@/components/expressions/label-gallery";
import { LabelVintagePhotos } from "@/components/expressions/label-vintage-photos";
import { LabelPhotoControls } from "@/components/expressions/label-photo-controls";
import { CharLevelSpec, Chips, Mashbills, Spec } from "@/components/expressions/label-specs";
import { T8keHint } from "@/components/expressions/t8ke-hint";
import { requireSession } from "@/lib/auth";
import { labelRank } from "@/lib/tournaments/label-rank-query";
import { nameWithYears } from "@/lib/other-names";
import { expressionOtherNames } from "@/lib/other-names-store";
import { releaseLabel } from "@/lib/releases";
import { expressionReleaseList } from "@/lib/releases-store";
import { getCurrency } from "@/lib/preferences";
import { categoryTextClass } from "@/lib/bottles/category-color";
import { colaLookupEnabled, colasForExpression, distilleriesByPermit } from "@/lib/cola/store";
import { ageLabel } from "@/lib/expressions/display";
import { listLabelPhotos } from "@/lib/expressions/label-photos";
import { bottlesOfLabel, categoryKindsById, expressionLinks, getExpression, tastingNotesForLabel } from "@/lib/expressions/queries";
import { isGinKind } from "@/lib/expressions/gin-details";
import { isAgaveKind, spiritAgeLabel, whiskeyCategoryGrains, CALVADOS_APPELLATION_LABELS, calvadosTotals, MEZCAL_FLAVOR_METHOD_LABELS, MEZCAL_PRODUCTION_LABELS, soleraText, type CalvadosAppellation, type MezcalProduction } from "@/lib/expressions/spirit-details";
import { whiskeyAge } from "@/lib/expressions/whiskey-age";
import { provenanceOf, provenanceTags, type ProvenanceInput } from "@/lib/provenance";
import { STRENGTH_TIER_LABELS, peatKindFor, proofSpread, spreadLabel, strengthTier } from "@/lib/expressions/rules";
import { formatDate, formatMoney, formatNumeric, humanise } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const [{ id }, user] = await Promise.all([params, requireSession()]);
  const row = Number.isInteger(Number(id)) ? await getExpression(Number(id), user.id) : null;
  return { title: row ? `${row.brand.name} ${row.expression.name}` : "Label" };
}

/** A tristate column as it reads: Yes, No, or nothing when unknown. */
function yesNo(value: boolean | null): string | null {
  return value === null ? null : value ? "Yes" : "No";
}

/** What tells one bottle of this label from another, in a few words. */
function releaseOf(bottle: Awaited<ReturnType<typeof bottlesOfLabel>>[number], group: string): string {
  if (["vodka", "amaro", "liqueur"].includes(group)) return "Standard bottle";
  const parts = [
    bottle.pickName ? `“${bottle.pickName}”` : null,
    bottle.pickedBy ? `picked by ${bottle.pickedBy}` : bottle.isSingleBarrelPick ? "private selection" : null,
    bottle.barrelNumber ? `barrel ${bottle.barrelNumber}` : bottle.isSingleBarrel ? "single barrel" : null,
    bottle.releaseName ?? (bottle.batch ? `batch ${bottle.batch}` : null),
    bottle.releaseYear && !bottle.releaseName?.includes(String(bottle.releaseYear)) ? String(bottle.releaseYear) : null,
  ].filter(Boolean);
  if (parts.length === 0) return "Standard";
  const text = parts.join(", ");
  return text[0]!.toUpperCase() + text.slice(1);
}

/** What kind of bottle a tasting was of, when it was not a standard one: a private selection, a single barrel, a release. */
function NoteProvenance({ note }: { note: ProvenanceInput }) {
  const tags = provenanceTags(provenanceOf(note));
  return tags.length > 0 ? <p className="text-xs text-muted-foreground break-words">{tags.join(" · ")}</p> : null;
}

/**
 * A label's own page: the product, read rather than edited. Labels are the
 * reference library and the collection is what you own (DESIGN.md §15), so
 * this is the label's specs and approvals with every bottle of it you have
 * alongside — which, for single barrels and picks, is a side-by-side of every
 * barrel. Laid out like a bottle's page, so the two read as one world.
 */
export default async function LabelPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ photo?: string }>;
}) {
  const [{ id }, { photo }] = await Promise.all([params, searchParams]);
  const expressionId = Number(id);
  if (!Number.isInteger(expressionId)) notFound();

  const user = await requireSession();
  const currency = await getCurrency();
  // Someone else's label is simply not found.
  const row = await getExpression(expressionId, user.id);
  if (!row) notFound();

  const [links, owned, notes, colas, otherNames, releases, gallery] = await Promise.all([
    expressionLinks(expressionId),
    bottlesOfLabel(expressionId, user.id),
    tastingNotesForLabel(expressionId, user.id),
    colasForExpression(expressionId, user.id),
    expressionOtherNames(expressionId),
    expressionReleaseList(expressionId),
    listLabelPhotos(expressionId, user.id),
  ]);
  const tournamentRank = await labelRank(user.id, expressionId, {
    categoryId: row.category.id,
    categoryName: row.category.name,
    bottleIds: owned.map((b) => b.id),
  });
  const distilleryMatches = await distilleriesByPermit(
    user.id,
    colas.map((cola) => cola.permitNumber),
  );

  const e = row.expression;
  const group = row.category.fieldGroup;
  const kind = (await categoryKindsById())[row.category.id] ?? "other";
  const whiskeyAgeInfo = group === "whiskey" ? whiskeyAge(e, kind) : null;
  const knownAge = ageLabel({ ageYears: e.ageYears, ageMonths: e.ageMonths, ageDays: e.ageDays, ageStatement: null });
  const shownAge = whiskeyAgeInfo?.text ?? (group === "vodka" || (group === "gin" && !e.isAgedGin) || ((group === "amaro" || group === "liqueur" || group === "rum") && !e.isAged) ? null : group === "gin" && e.isNas ? "NAS" : spiritAgeLabel(kind, e.tequilaClass, e.brandyGrade, knownAge) ?? ageLabel(e) ?? (e.isNas ? "NAS" : null));
  const title = `${row.brand.name} ${e.name}`;
  // A cask-strength label has no one proof: show what its releases and bottles span. Navy Strength and Overproof
  // come from the proof itself.
  // Cask strength is not offered for agave and gin; an old tick stays in the data but is not shown.
  const caskStrength = e.isCaskStrength && !isAgaveKind(kind) && !isGinKind(kind);
  const spread = caskStrength && !e.proof ? proofSpread(releases.map((r) => r.proof), owned.map((b) => b.proof)) : null;
  const tier = strengthTier(group, e.proof);
  const heroPath = e.photoPath ?? owned.find((bottle) => bottle.filePath !== null)?.filePath ?? null;

  const onShelf = owned.filter((bottle) => bottle.status === "owned" || bottle.status === "open");
  const paid = owned.map((bottle) => (bottle.pricePaid === null ? null : Number(bottle.pricePaid))).filter((v): v is number => v !== null);
  const averagePaid = paid.length > 0 ? paid.reduce((sum, v) => sum + v, 0) / paid.length : null;
  const ratings = notes.map((note) => (note.rating === null ? null : Number(note.rating))).filter((v): v is number => v !== null);
  const averageRating = ratings.length > 0 ? ratings.reduce((sum, v) => sum + v, 0) / ratings.length : null;

  const stamps: StampSpec[] = [
    { kind: "bottled-in-bond", ownerId: e.id, active: kind === "american" && e.isBottledInBond },
    { kind: "cask-strength", ownerId: e.id, active: !["vodka", "amaro", "liqueur"].includes(group) && caskStrength, detail: e.proof ? `${formatNumeric(e.proof)}°` : undefined },
    { kind: "straight", ownerId: e.id, active: kind === "american" && e.isStraight },
    // Always single barrel, like the bottle's own stamp: only where a bottle can be one (not vodka, amaro, liqueur; rum and gin when aged).
    { kind: "single-barrel", ownerId: e.id, active: e.alwaysSingleBarrel && !["vodka", "amaro", "liqueur"].includes(group) && (group !== "rum" || e.isAged) && (group !== "gin" || e.isAgedGin) },
    { kind: "nas", ownerId: e.id, active: e.isNas && (group === "whiskey" || (group === "gin" && e.isAgedGin) || ((group === "amaro" || group === "liqueur" || group === "rum") && e.isAged)) },
  ];

  const guideShelf = await fieldGuideShelf(user.id);
  const guidePhotos = gallery.map((p) => ({ key: `label:${p.id}`, filePath: p.filePath, thumbPath: p.thumbPath, isCutout: p.isCutout, caption: p.caption }));
  if (guidePhotos.length === 0 && heroPath) guidePhotos.push({ key: "fallback", filePath: heroPath, thumbPath: null, isCutout: null, caption: null });

  return (<GuideSelectionProvider><div className="field-guide">
    <BottleStamps stamps={stamps} />
    <div className="fg-topbar"><p><Link href="/expressions">Labels</Link> · <span className={categoryTextClass(group)}>{row.category.name}</span></p><div className="fg-actions"><Button asChild><Link href={`/bottles/new?expression=${expressionId}`}>Add a bottle of this</Link></Button><Button variant="outline" asChild><Link href={`/expressions/${expressionId}/edit`}>Edit label</Link></Button><DeleteExpressionButton expressionId={expressionId} name={title} /></div></div>
    <div className="fg-layout"><div className="fg-main">
      <div className="fg-identity"><GuideGallery photos={guidePhotos} category={row.category.name} title={title} /><header className="fg-identity-copy"><p className="fg-brand"><Link href={`/brands/${row.brand.slug}` as Route}>{row.brand.name}</Link></p><h1>{e.name}</h1>
        {otherNames.length ? <p className="fg-identity-detail">Also known as {otherNames.map(nameWithYears).join(" · ")}</p> : null}
        <div className="fg-specs"><span className={categoryTextClass(group)}>{row.category.name}</span>{e.proof ? <GuideFactComparison shelf={guideShelf} proof={e.proof} /> : <span>{caskStrength ? spreadLabel(spread) : "Proof not recorded"}</span>}{e.abv ? <span>{formatNumeric(e.abv)}% ABV</span> : null}<span>{formatSize(e.sizeMl)}</span></div>
        {stamps[0]?.active ? <div className="fg-specs"><GuideFactComparison shelf={guideShelf} bond /></div> : null}
        <StampDesignations stamps={stamps.filter((stamp) => stamp.kind !== "bottled-in-bond")} />
        {tournamentRank ? <p className="fg-identity-detail"><Link href={`/tournaments/ranking?categoryId=${tournamentRank.categoryId}` as Route}>{tournamentRank.text}</Link></p> : null}
        <GuideOrigins links={links} shelf={guideShelf} />
      </header></div>
      <GuideComposition links={links} shelf={guideShelf} fieldGroup={group} showAge={group !== "vodka" && (group !== "gin" || e.isAgedGin) && (!["rum", "amaro", "liqueur"].includes(group) || e.isAged)} showFinishes={group !== "vodka" && (group !== "gin" || e.isAgedGin) && (!["rum", "amaro", "liqueur"].includes(group) || e.isAged)} ingredientsLabel={group === "rum" ? "Bases" : group === "agave" ? "Magueys" : "Ingredients"} age={<>{shownAge || "Not recorded"}{whiskeyAgeInfo?.inferred ? <p className="fg-muted">Inferred minimum · {whiskeyAgeInfo.explanation}</p> : null}</>} />
          <section className="flex flex-col gap-3 border-t border-border pt-6" aria-labelledby="label-bottles">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="label-bottles" className="text-xl">
                Your bottles of this
              </h2>
              <Link href={`/bottles/new?expression=${expressionId}`} className="text-sm text-primary hover:underline">
                Add another
              </Link>
            </div>
            {owned.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                None yet. The label is here for reference until one is on the shelf.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-foreground text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="py-1.5 pr-3 font-semibold">
                        <span className="sr-only">Fill</span>
                      </th>
                      <th className="py-1.5 pr-4 font-semibold">Vintage</th>
                      <th className="py-1.5 pr-4 font-semibold">Proof</th>
                      <th className="py-1.5 pr-4 font-semibold">Store</th>
                      <th className="py-1.5 pr-4 font-semibold">Acquired</th>
                      <th className="py-1.5 pr-4 text-right font-semibold">Paid</th>
                      <th className="py-1.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {owned.map((bottle) => (
                      <tr key={bottle.id} className="border-b border-border align-middle">
                        <td className="py-2 pr-3">
                          <FillGauge value={bottle.fillPct} readOnly fieldGroup={group} height={32} label={`Fill ${bottle.fillPct}%`} sealed={isSealedBottle(bottle)} />
                        </td>
                        <td className="py-2 pr-4">
                          <Link href={`/bottles/${bottle.id}`} className="font-medium hover:text-accent hover:underline">
                            {releaseOf(bottle, group)}
                          </Link>
                        </td>
                        <td className="py-2 pr-4 tabular-nums">
                          {bottle.proof ? (
                            formatNumeric(bottle.proof)
                          ) : (
                            <span className="text-muted-foreground" title="As the label">
                              {formatNumeric(e.proof)}
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-4">
                          {bottle.store?.slug ? (
                            <Link href={`/stores/${bottle.store.slug}` as Route} className="hover:text-accent">
                              {bottle.store.name}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="py-2 pr-4">{bottle.dateAcquired ? formatDate(bottle.dateAcquired) : "—"}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {bottle.pricePaid ? formatMoney(bottle.pricePaid, currency) : "—"}
                        </td>
                        <td className="py-2">
                          <StatusMark status={bottle.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
      <details className="fg-more"><summary>More label details and vintages</summary>          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 py-2 sm:grid-cols-3">
            <Spec
              label="Proof"
              value={
                caskStrength && !e.proof ? spreadLabel(spread) : formatNumeric(e.proof)
              }
            />
            <Spec label="ABV" value={e.abv ? `${formatNumeric(e.abv)}%` : null} />
            {tier ? <Spec label="Strength" value={STRENGTH_TIER_LABELS[tier]} /> : null}
            <Spec label="Age" value={whiskeyAgeInfo?.inferred ? <abbr tabIndex={0} title={whiskeyAgeInfo.explanation ?? undefined} className="cursor-help italic no-underline">{shownAge}</abbr> : shownAge} />
            {group === "gin" ? <Spec label="Style" value={kind === "genever" ? null : e.ginStyle} /> : null}
            {group === "gin" ? <Spec label="Aged" value={e.isAgedGin ? "Yes" : "No"} /> : null}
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
            {group === "whiskey" && e.isNonChillFiltered ? <Spec label="Filtration" value="Non-chill filtered" /> : null}
            {(kind === "canadian" || kind === "irish") && e.isAdditiveFree ? <Spec label="Additives" value="Additive free" /> : null}
            <Spec label="Size" value={formatSize(e.sizeMl)} />
            <Spec label="UPC" value={e.upc} />
            {group === "whiskey" ? <Spec label="Cooperage" value={row.cooperage} /> : null}
            {kind !== "scotch" ? <Spec label="Entry Proof" value={e.entryProof ? formatNumeric(e.entryProof) : null} /> : null}
            {group !== "whiskey" ? <Spec label="Chill Filtered" value={yesNo(e.isChillFiltered)} /> : null}
            {group !== "whiskey" ? <Spec label="Colour Added" value={yesNo(e.colorAdded)} /> : null}
          </dl>
          {group !== "whiskey" ? <CharLevelSpec value={e.charLevel} /> : null}
          <StampDesignations stamps={stamps} />

          <div className="flex flex-col gap-4 border-t border-border pt-6">
            <Chips
              label={group === "rum" ? "Distilleries / Estates" : "Distilleries"}
              items={links.distilleries}
              hrefFor={(item) => (item.slug ? (`/distilleries/${item.slug}` as Route) : null)}
            />
            {group === "gin" ? <>
                <Chips label="Botanicals" items={links.ingredients.filter((item) => item.kind === "botanical")} hrefFor={ingredientHref} />
                <Chips label="Base spirits" items={links.ingredients.filter((item) => item.kind === "gin_base")} hrefFor={ingredientHref} />
              </> : group === "vodka" || group === "amaro" || group === "liqueur" ? <>
                {group === "vodka" ? <Chips label="Base Ingredients" items={links.ingredients.filter((item) => item.kind === "vodka_base")} hrefFor={ingredientHref} /> : null}
                {group === "amaro" ? <Chips label="Botanicals" items={links.ingredients.filter((item) => item.kind === "botanical")} hrefFor={ingredientHref} /> : null}
                {group === "liqueur" ? <Chips label="Base Ingredients" items={links.ingredients.filter((item) => item.kind === "liqueur_base")} hrefFor={ingredientHref} /> : null}
                {group === "liqueur" || kind === "flavored-vodka" ? <Chips label="Flavors" items={links.ingredients.filter((item) => item.kind === "flavor")} hrefFor={ingredientHref} /> : null}
              </> : group === "rum" || group === "agave" || group === "brandy"
              ? <>
                <Chips label={group === "agave" ? "Magueys" : group === "brandy" ? "Distillate" : "Base"} items={links.ingredients.filter((item) => item.kind !== "flavor")} hrefFor={ingredientHref} exact />
                {kind === "spiced-rum" || kind === "mezcal" ? <Chips label="Flavors" items={links.ingredients.filter((item) => item.kind === "flavor")} hrefFor={ingredientHref} /> : null}
              </>
              : group === "other"
              ? <>
                {kind === "shochu" ? <Chips label="Base Ingredients" items={links.ingredients.filter((item) => item.kind === "vodka_base")} hrefFor={ingredientHref} /> : <Chips label="Botanicals" items={links.ingredients.filter((item) => item.kind === "botanical")} hrefFor={ingredientHref} />}
              </>
              : <>{whiskeyCategoryGrains(row.category.slug) ? <dl><Spec label="Category grains" value={whiskeyCategoryGrains(row.category.slug)} /></dl> : null}<Mashbills items={links.mashbills} />{kind === "flavored-whisky" ? <Chips label="Flavors" items={links.ingredients.filter((item) => item.kind === "flavor")} hrefFor={ingredientHref} /> : null}</>}
            {(group !== "gin" || e.isAgedGin) && (group !== "vodka") && ((group !== "amaro" && group !== "liqueur" && group !== "rum") || e.isAged) ? <Chips
              label={["canadian", "irish", "scotch", "amaro", "liqueur", "chocolate-liqueur", "cream-liqueur"].includes(kind) ? "Cask Types" : "Finishes"}
              items={links.finishes}
              hrefFor={(item) => (item.slug ? (`/finishes/${item.slug}` as Route) : null)}
            /> : null}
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

          {releases.length > 0 && !["vodka", "amaro", "liqueur"].includes(group) ? (
            <div className="border-t border-border pt-6">
              <h2 className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Vintages</h2>
              <table className="w-full text-sm tabular-nums">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 font-normal">Vintage</th>
                    <th className="py-1 font-normal">Proof</th>
                    <th className="py-1 font-normal">Age</th>
                    <th className="py-1 font-normal">MSRP</th>
                  </tr>
                </thead>
                <tbody>
                  {releases.map((r) => (
                    <tr key={r.id} className="border-t border-border">
                      <td className="py-1">
                        <Link href={`/expressions/${expressionId}/vintages/${r.id}` as Route} className="hover:text-accent hover:underline">
                          {releaseLabel(r)}
                        </Link>
                      </td>
                      <td className="py-1">{r.proof ? formatNumeric(r.proof) : "—"}</td>
                      <td className="py-1">{ageLabel(r) || "—"}</td>
                      <td className="py-1">{r.msrp ? formatMoney(r.msrp, currency) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {e.description ? <p className="border-t border-border pt-6 text-sm">{e.description}</p> : null}



          <ColaApprovals
            mode="label"
            className="border-t border-border pt-6"
            expressionId={expressionId}
            brandName={row.brand.name}
            colas={colas}
            lookupEnabled={colaLookupEnabled()}
            distilleryMatches={distilleryMatches}
          />

</details>
      <details className="fg-more" open={photo === "failed"}><summary>Manage label photos</summary>
        <LabelGallery key={gallery.map((p) => `${p.id}${p.isHero ? "h" : ""}`).join(",")} expressionId={expressionId} category={row.category.name} photos={gallery.map(({ id, filePath, thumbPath, isCutout, isHero }) => ({ id, filePath, thumbPath, isCutout, isHero }))} />
        <LabelVintagePhotos expressionId={expressionId} category={row.category.name} vintages={releases.flatMap((release) => release.photoPath === null ? [] : [{ id: release.id, name: releaseLabel(release), filePath: release.photoPath, thumbPath: release.photoThumbPath, isCutout: release.photoIsCutout }])} />
        <LabelPhotoControls expressionId={expressionId} hasPhoto={e.photoPath !== null} initialError={photo === "failed" ? "The label saved, but its photo did not upload. Try again here." : null} />
      </details>
    </div><aside className="fg-sidebar"><section className="fg-ownership"><h2>Your collection</h2><dl className="fg-purchase"><dt>Bottles</dt><dd>{owned.length}</dd><dt>On shelf</dt><dd>{onShelf.length}</dd><dt>Average paid</dt><dd>{averagePaid === null ? "Not recorded" : formatMoney(String(averagePaid), currency)}</dd><dt>MSRP</dt><dd>{e.msrp !== null ? formatMoney(e.msrp, currency) : "Not recorded"}</dd></dl></section>
      <GuidePinnedConnections links={links} shelf={guideShelf} />
      <GuideOpinion notes={notes} scope="label" />
      <details className="fg-more"><summary>All tasting details</summary>          <section className="flex flex-col gap-3 border-t border-border pt-6" aria-labelledby="label-notes">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="label-notes" className="text-xl">
                Tasting notes
              </h2>
              {averageRating !== null ? (
                <p className="flex items-center gap-1 text-sm text-muted-foreground">
                  Average {formatNumeric(String(Math.round(averageRating * 10) / 10))} across {ratings.length}
                  <T8keHint />
                </p>
              ) : null}
            </div>
            {notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing tasted yet. Notes are added on a bottle&rsquo;s page, and every bottle&rsquo;s show here.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {notes.map((note) => (
                  <li key={note.id} className="flex flex-col gap-1 py-3 first:pt-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <NoteWhen bottleId={note.bottleId}>
                        {formatDate(note.tastedOn)}
                        {pourNote(note.source, note.tastedAt) ? (
                          <span className="font-normal text-muted-foreground">
                            {" · "}
                            {pourNote(note.source, note.tastedAt)}
                          </span>
                        ) : null}
                      </NoteWhen>
                      {note.rating !== null ? <span className="tabular-nums">{formatNumeric(note.rating)} / 10</span> : null}
                    </div>
                    <NoteProvenance note={note} />
                    {[
                      ["Nose", note.nose],
                      ["Palate", note.palate],
                      ["Finish", note.finish],
                      ["Overall", note.overall],
                    ]
                      .filter(([, text]) => text)
                      .map(([heading, text]) => (
                        <p key={heading} className="text-sm">
                          <span className="text-xs uppercase tracking-wide text-muted-foreground">{heading}</span> {text}
                        </p>
                      ))}
                  </li>
                ))}
              </ul>
            )}
          </section></details>
    </aside></div>
  </div></GuideSelectionProvider>);
}
