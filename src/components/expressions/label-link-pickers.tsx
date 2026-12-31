"use client";

import * as React from "react";
import type { FieldGroup } from "@/db/schema";
import { countryForKind } from "@/lib/admin/distillery-defaults";
import type { Option } from "@/lib/admin/types";
import { effectiveRows, totalsOf } from "@/lib/expressions/finish-picker-model";
import { isGinKind } from "@/lib/expressions/gin-details";
import type { CategoryKind } from "@/lib/expressions/rules";
import { countryForDistillery, type IngredientChoice } from "@/lib/expressions/spirit-details";
import { CalvadosFruitTable } from "./calvados-fruit-table";
import { FinishPicker } from "./finish-picker";
import { IngredientPicker } from "./ingredient-picker";
import { OrderedPicker, serializeLinks, type LinkedRow } from "./ordered-picker";

/**
 * A label's distilleries, ingredients, mashbills and finishes, as the label form edits them. They are here, and not in
 * the form, so the bulk editor's cells open exactly these (same pickers, same rules for which spirit gets which, same
 * messages) and the two cannot drift apart. The form renders all four in this order; a cell renders one.
 */
export type LabelLinks = { distilleries: LinkedRow[]; mashbills: LinkedRow[]; finishes: LinkedRow[]; ingredients?: IngredientChoice[] };

type Common = {
  fieldGroup: FieldGroup;
  kind: CategoryKind | null;
  links: LabelLinks;
  onLinksChange: (next: LabelLinks) => void;
};

/** Cask-type spirits list known casks without an order or a duration. */
const CASK_TYPE_KINDS = ["canadian", "irish", "scotch", "amaro", "liqueur", "chocolate-liqueur", "cream-liqueur"];

/** Linking a distillery can bring its region and origin along, so its changes go through `changeLinks`. */
/** What the label form adds to a picker: the pairing suggestions under each row, and the hooks that keep its option lists current. */
type PickerExtras = {
  onOptionCreated?: (option: Option) => void;
  renderRowExtra?: (row: LinkedRow) => React.ReactNode;
};

export function DistilleryPicker({ fieldGroup, kind, options, links, changeLinks, brand, onOptionCreated, renderRowExtra, sheet = false }: Omit<Common, "onLinksChange"> & PickerExtras & { sheet?: boolean } & { options: Option[]; changeLinks: (next: LabelLinks) => void; brand?: Option }) {
  const defaultCountry = kind ? countryForKind(kind) : null;
  return (
    <OrderedPicker
      name="distilleryLinks"
      label={fieldGroup === "rum" ? "Distilleries / Estates" : "Distilleries"}
      description="Every distillery that contributed, in the order you would list them. Tick Inferred when the label does not name it and you worked it out elsewhere."
      resource="distilleries"
      options={options.filter((option) => !option.country || countryForDistillery(kind, option.country))}
      {...(defaultCountry !== null ? { defaultCountry } : {})}
      {...(kind ? { detailKind: kind } : {})}
      amountLabel="Share"
      amountSuffix="%"
      amountMax={100}
      {...(sheet ? { table: { name: "Distillery", third: "Source", add: "+ Add distillery: type a name" } } : {})}
      inferable
      undisclosable
      value={links.distilleries}
      onChange={(rows) => changeLinks({ ...links, distilleries: rows })}
      {...(brand ? { brand } : {})}
      {...(onOptionCreated ? { onOptionCreated } : {})}
      {...(renderRowExtra ? { renderRowExtra } : {})}
    />
  );
}

export function IngredientPickers({ fieldGroup, kind, links, onLinksChange, piscoLand = null, appellation = null, sheet = false }: Common & { piscoLand?: "Peru" | "Chile" | null; appellation?: string | null; sheet?: boolean }) {
  const chosen = links.ingredients ?? [];
  const only = (name: string) => (selected: IngredientChoice[]) => onLinksChange({ ...links, ingredients: [...chosen.filter((item) => item.kind !== name), ...selected] });
  if (fieldGroup === "gin" && isGinKind(kind)) {
    return (
      <>
        <IngredientPicker sheet={sheet} sheetLabel kind="botanical" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("botanical")} />
        <IngredientPicker sheet={sheet} sheetLabel kind="gin_base" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("gin_base")} />
        <input type="hidden" name="ingredientLinks" value={JSON.stringify(chosen)} />
        <input type="hidden" name="mashbillLinks" value={serializeLinks(links.mashbills)} />
      </>
    );
  }
  if (fieldGroup === "vodka" || fieldGroup === "amaro" || fieldGroup === "liqueur") {
    return (
      <>
        {fieldGroup === "vodka" ? <IngredientPicker sheet={sheet} kind="vodka_base" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("vodka_base")} /> : null}
        {fieldGroup === "amaro" ? <IngredientPicker sheet={sheet} kind="botanical" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("botanical")} /> : null}
        {fieldGroup === "liqueur" ? <IngredientPicker sheet={sheet} sheetLabel kind="liqueur_base" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("liqueur_base")} /> : null}
        {fieldGroup === "liqueur" || kind === "flavored-vodka" ? <IngredientPicker sheet={sheet} sheetLabel kind="flavor" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("flavor")} /> : null}
        <input type="hidden" name="ingredientLinks" value={JSON.stringify(chosen)} />
      </>
    );
  }
  // Flavored whisky has Flavors; absinthe and akvavit have Botanicals; shochu has a base (sweet potato, barley, rice).
  const extra = fieldGroup === "whiskey" && kind === "flavored-whisky" ? "flavor" as const
    : fieldGroup === "other" && (kind === "absinthe" || kind === "akvavit") ? "botanical" as const
    : fieldGroup === "other" && kind === "shochu" ? "vodka_base" as const : null;
  if (extra) {
    return (
      <>
        <IngredientPicker sheet={sheet} kind={extra} categoryKind={kind} value={chosen} hiddenName={null} onChange={only(extra)} />
        <input type="hidden" name="ingredientLinks" value={JSON.stringify(chosen)} />
      </>
    );
  }
  if (fieldGroup === "agave" && kind === "mezcal") {
    // A mezcal's maguey is a free list; its flavors (Abocado con, Destilado con) are an optional list of their own.
    return (
      <>
        <IngredientPicker sheet={sheet} sheetLabel kind="maguey" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("maguey")} />
        <IngredientPicker sheet={sheet} sheetLabel kind="flavor" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("flavor")} />
        <input type="hidden" name="ingredientLinks" value={JSON.stringify(chosen)} />
      </>
    );
  }
  if (fieldGroup === "rum" && kind === "spiced-rum") {
    // A spiced rum has its flavors besides its base.
    return (
      <>
        <IngredientPicker sheet={sheet} sheetLabel kind="rum_base" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("rum_base")} />
        <IngredientPicker sheet={sheet} sheetLabel kind="flavor" categoryKind={kind} value={chosen} hiddenName={null} onChange={only("flavor")} />
        <input type="hidden" name="ingredientLinks" value={JSON.stringify(chosen)} />
      </>
    );
  }
  if (fieldGroup === "brandy" && kind === "calvados") {
    return <CalvadosFruitTable sheet={sheet} value={chosen} onChange={(ingredients) => onLinksChange({ ...links, ingredients })} appellation={appellation} />;
  }
  if (fieldGroup === "agave" || fieldGroup === "rum" || fieldGroup === "brandy") {
    return (
      <IngredientPicker sheet={sheet}
        kind={fieldGroup === "agave" ? "maguey" : fieldGroup === "rum" ? "rum_base" : "distillate"}
        categoryKind={kind}
        shares={kind === "cognac" || kind === "armagnac" || kind === "pisco"}
        country={piscoLand}
        value={chosen}
        onChange={(ingredients) => onLinksChange({ ...links, ingredients })}
      />
    );
  }
  return null;
}

export function MashbillPicker({ fieldGroup, kind, singleMalt, categoryName, mashbillCategory, options, links, onLinksChange, matchesOption, onOptionCreated, renderRowExtra, sheet = false }: Common & PickerExtras & { sheet?: boolean; singleMalt: boolean; categoryName: string | undefined; /** "bourbon" or "rye" when the label is one, for the popup's recipe warning. */ mashbillCategory?: string | null; options: Option[]; matchesOption?: (option: Option) => boolean }) {
  if (fieldGroup === "gin") return null;
  if (fieldGroup === "rum" || fieldGroup === "agave" || fieldGroup === "brandy" || fieldGroup === "vodka" || fieldGroup === "amaro" || fieldGroup === "liqueur" || (fieldGroup === "other" && (kind === "absinthe" || kind === "akvavit" || kind === "shochu"))) {
    // Older mashbill links remain stored while the relevant spirit uses ingredients.
    return <input type="hidden" name="mashbillLinks" value={serializeLinks(links.mashbills)} />;
  }
  if (singleMalt) {
    return (
      <>
        {sheet ? (
          <div className="flex min-h-[25px] items-center gap-1.5 text-[12px]"><span className="sr-only">Mashbill</span>100% Malted Barley <span className="text-muted-foreground">· fixed for single malt</span></div>
        ) : (
        <div className="border border-border p-4">
          <p className="text-sm font-medium">Mashbill</p>
          <p className="mt-1 text-sm text-muted-foreground">100% Malted Barley</p>
        </div>
        )}
        <input type="hidden" name="mashbillLinks" value={serializeLinks(links.mashbills)} />
      </>
    );
  }
  // Once every finish share is filled and adds to 100, each mashbill's share is their sum and is not typed.
  const pairTotals = totalsOf(links.finishes, links.mashbills.map((row) => row.id));
  const lockedMashbillShares = pairTotals.started && !pairTotals.error && Object.keys(pairTotals.mashbillShares).length > 0
    ? Object.fromEntries(Object.entries(pairTotals.mashbillShares).map(([id, share]) => [id, String(share)]))
    : undefined;
  return (
    <>
      {categoryName === "Pot Still Irish Whiskey" ? <p className="text-sm text-muted-foreground">Category grains: malted and unmalted barley, at least 30% each. Link a recipe only for disclosed details; its undisclosed share can stay unknown.</p> :
        categoryName === "Malt Irish Whiskey" || categoryName === "Single Malt Scotch Whisky" ? <p className="text-sm text-muted-foreground">Category grains: 100% malted barley. A linked recipe is optional.</p> : null}
      <OrderedPicker
        name="mashbillLinks"
        label="Mashbills"
        description="One per contributing recipe. A blend of three has three. With more than one distillery above, say which one made each. Mark one Inferred when the label does not say and you worked it out elsewhere."
        resource={null}
        emptyHint="No mashbills yet — add a new one from here."
        {...(mashbillCategory ? { detailCategory: mashbillCategory } : {})}
        options={options}
        {...(matchesOption ? { matchesOption } : {})}
        {...(onOptionCreated ? { onOptionCreated } : {})}
        {...(renderRowExtra ? { renderRowExtra } : {})}
        amountLabel="Share"
        amountSuffix="%"
        amountMax={100}
        {...(sheet ? { table: { name: "Recipe", third: "Made by", source: "Source", add: "+ Add mashbill" } } : {})}
        inferable
        value={links.mashbills}
        onChange={(rows) => onLinksChange({ ...links, mashbills: rows })}
        distilleryChoices={links.distilleries.map((d) => ({ id: d.id, name: d.label }))}
        {...(lockedMashbillShares ? { lockedAmounts: lockedMashbillShares } : {})}
      />
    </>
  );
}

export function FinishPickers({ kind, shown, options, links, onLinksChange, barrelType = null, sheet = false }: Common & { sheet?: boolean; shown: boolean; options: Option[]; barrelType?: { suggestions: ReadonlyArray<string> } | null }) {
  const caskTypes = CASK_TYPE_KINDS.includes(kind ?? "");
  if (!shown) {
    // A hidden picker is not an instruction to erase previously saved casks.
    return <input type="hidden" name="finishLinks" value={serializeLinks(effectiveRows(links.finishes, links.mashbills.map((row) => row.id)))} />;
  }
  return (
    <FinishPicker
      sheet={sheet}
      {...(sheet ? { table: { name: barrelType ? "Barrel type" : caskTypes ? "Cask type" : "Finish", third: "", none: true, add: barrelType ? "+ Barrel Type" : caskTypes ? "+ Cask Types" : "+ Finish (in order, with months)" } } : {})}
      mashbills={links.mashbills}
      finishes={links.finishes}
      name="finishLinks"
      label={barrelType ? "Barrel Type" : caskTypes ? "Cask Types" : "Finishes"}
      description={barrelType ? "The barrel it was aged in, if you know it." : caskTypes ? "Known casks, without assuming a finishing order or duration." : "In sequence, for a double or triple finish."}
      resource="finishes"
      {...(barrelType ? { detailNoun: "barrel type", maxRows: 1, ...(barrelType.suggestions.length > 0 ? { suggestions: barrelType.suggestions } : {}) } : caskTypes ? { detailNoun: "cask type" } : {})}
      options={options}
      amountLabel="Months"
      amountSuffix="mo"
      showOrder={!caskTypes && !barrelType}
      showAmount={!caskTypes && !barrelType}
      onChange={(rows) => onLinksChange({ ...links, finishes: rows })}
    />
  );
}

/** Whether the mashbill picker draws anything for this spirit (it keeps only a hidden field for the rest): the data-sheet look uses it to leave out an empty row. */
export function mashbillShown(fieldGroup: FieldGroup, kind: CategoryKind | null): boolean {
  if (fieldGroup === "gin") return false;
  if (fieldGroup === "rum" || fieldGroup === "agave" || fieldGroup === "brandy" || fieldGroup === "vodka" || fieldGroup === "amaro" || fieldGroup === "liqueur" || (fieldGroup === "other" && (kind === "absinthe" || kind === "akvavit" || kind === "shochu"))) return false;
  return true;
}

/** The data-sheet row label for a spirit's ingredient list, or null when it has none. */
export function ingredientRowLabel(fieldGroup: FieldGroup, kind: CategoryKind | null): string | null {
  if (fieldGroup === "gin" && isGinKind(kind)) return "Ingredients";
  if (fieldGroup === "vodka") return kind === "flavored-vodka" ? "Ingredients" : "Base";
  if (fieldGroup === "amaro") return "Botanicals";
  if (fieldGroup === "liqueur") return "Ingredients";
  if (fieldGroup === "whiskey") return kind === "flavored-whisky" ? "Flavors" : null;
  if (fieldGroup === "other") return kind === "absinthe" || kind === "akvavit" ? "Botanicals" : kind === "shochu" ? "Base" : null;
  if (fieldGroup === "rum") return kind === "spiced-rum" ? "Ingredients" : "Base";
  if (fieldGroup === "agave") return kind === "mezcal" ? "Ingredients" : "Maguey";
  if (fieldGroup === "brandy") return kind === "calvados" ? "Fruit" : kind === "pisco" || kind === "cognac" || kind === "armagnac" ? "Grapes" : "Fruit";
  return null;
}
