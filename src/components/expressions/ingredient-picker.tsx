"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ingredientOptionsAction } from "@/app/(app)/expressions/actions";
import type { IngredientKind } from "@/db/schema";
import { fixedIngredient, ingredientAllowed, parseShare, shareNote, type IngredientChoice } from "@/lib/expressions/spirit-details";
import type { CategoryKind } from "@/lib/expressions/rules";
import { X } from "lucide-react";
import { BRANDY_FRUITS, fruitFamily, grapeSuggestions, GIN_BASES, GIN_BOTANICALS, RUM_BASES, SHOCHU_BASES, VODKA_BASES } from "@/lib/expressions/ingredient-presets";
import { isGinKind } from "@/lib/expressions/gin-details";
import { ADD_CHIP, BARE_INPUT, CHIP } from "@/components/sheet/chip-styles";
import { cn } from "@/lib/utils";

const labelFor = (kind: IngredientKind) => kind === "maguey" ? "Magueys" : kind === "distillate" ? "Distillate" : kind === "botanical" ? "Botanicals" : kind === "flavor" ? "Flavors" : kind === "vodka_base" || kind === "liqueur_base" ? "Base Ingredients" : "Base";

export function IngredientPicker({ kind, categoryKind, value, onChange, hiddenName = "ingredientLinks", shares = false, country = null, sheet = false, sheetLabel = false }: {
  kind: IngredientKind;
  categoryKind: CategoryKind | null;
  value: IngredientChoice[];
  onChange: (value: IngredientChoice[]) => void;
  hiddenName?: string | null;
  /** Each row has a Share (%) box and the list a total: the grapes of a Cognac, Armagnac or pisco. */
  shares?: boolean;
  /** A pisco's country (from its distillery), which picks its grape suggestions. */
  country?: "Peru" | "Chile" | null;
  /** The data-sheet look: the label is the row's, so no box and no visible legend. */
  sheet?: boolean;
  /** With `sheet`: show the list's own name (a row that holds several lists, like botanicals and base spirits). */
  sheetLabel?: boolean;
}) {
  const Box = sheet ? "div" : "fieldset";
  const [shareText, setShareText] = React.useState<Record<string, string>>({});
  const [known, setKnown] = React.useState<IngredientChoice[]>([]);
  const [text, setText] = React.useState("");
  const [rejected, setRejected] = React.useState<string | null>(null);
  const [customBase, setCustomBase] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void ingredientOptionsAction(kind).then((items) => { if (live) setKnown(items); }).catch(() => {});
    return () => { live = false; };
  }, [kind]);

  const fixed = fixedIngredient(categoryKind);
  const fixedHere = fixed !== null && fixed.kind === kind;
  const selected = fixedHere ? [fixed]
    : kind === "botanical" && isGinKind(categoryKind) ? [{ name: "Juniper", kind: "botanical" as const }, ...value.filter((item) => item.kind === "botanical" && item.name.toLocaleLowerCase() !== "juniper")]
    : value.filter((item) => (!item.kind || item.kind === kind) && ingredientAllowed(categoryKind, item));
  const presets = kind === "rum_base" ? RUM_BASES : kind === "botanical" && isGinKind(categoryKind) ? GIN_BOTANICALS : kind === "gin_base" ? GIN_BASES : kind === "vodka_base" ? (categoryKind === "shochu" ? SHOCHU_BASES : VODKA_BASES) : [];
  const grapes = kind === "distillate" ? grapeSuggestions(categoryKind, country) : [];
  const presetChoices: IngredientChoice[] = kind === "distillate"
    ? grapes.length > 0
      ? grapes.map((name) => ({ name, kind, family: "grape" }))
      : Object.entries(BRANDY_FRUITS).map(([name, family]) => ({ name, kind, family }))
    : presets.map((name): IngredientChoice => ({ name, kind }));
  const suggestions = [...presetChoices, ...known]
    .filter((item, index, all) => ingredientAllowed(categoryKind, item) && all.findIndex((candidate) => candidate.name.toLocaleLowerCase() === item.name.toLocaleLowerCase()) === index);
  const add = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 120) return;
    setRejected(null);
    const existing = suggestions.find((item) => item.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase());
    // A fruit's family comes from its name, so several fruits of different families can sit on one label.
    const item: IngredientChoice = { ...(existing ?? { name: trimmed, kind, ...(kind === "distillate" ? { family: fruitFamily(categoryKind, trimmed) } : {}) }), isManual: true };
    if (!ingredientAllowed(categoryKind, item)) {
      setRejected(categoryKind === "calvados" ? `${trimmed} can't be a Calvados base: it is made from apples or pears.` : `${trimmed} can't be a ${categoryKind === "armagnac" ? "Armagnac" : categoryKind === "pisco" ? "Pisco" : "Cognac"} base: it is made from grapes.`);
      return;
    }
    if (selected.some((row) => row.name.toLocaleLowerCase() === item.name.toLocaleLowerCase())) {
      onChange(selected.map((row) => row.name.toLocaleLowerCase() === item.name.toLocaleLowerCase() ? { ...row, isManual: true } : row));
      setText("");
      return;
    }
    onChange([...selected, item]);
    setText("");
    setCustomBase(false);
  };

  if (sheet) {
    // The data-sheet look: what is chosen as chips (a share is a small box inside the chip), the presets and the add box as dashed chips.
    const placeholder = kind === "maguey" ? "Espadín, Tobalá…" : kind === "flavor" ? "Add a flavor" : kind === "vodka_base" || kind === "liqueur_base" ? "Add a base ingredient" : kind === "rum_base" ? "Name the other base" : kind === "botanical" ? "Search or add a botanical" : kind === "gin_base" ? "Search or add a base" : kind === "distillate" ? "Type a fruit — Ugni Blanc, Apple…" : "Apple, Ugni Blanc…";
    const matching = (kind === "botanical" || kind === "gin_base") && text.trim()
      ? suggestions.filter((item) => item.name.toLocaleLowerCase().includes(text.trim().toLocaleLowerCase()) && !selected.some((row) => row.name.toLocaleLowerCase() === item.name.toLocaleLowerCase())).slice(0, 12)
      : [];
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className={sheetLabel ? "text-[10px] uppercase tracking-[0.06em] text-muted-foreground" : "sr-only"}>{labelFor(kind)}</span>
        {fixedHere ? (
          <p className="text-[12px]">{fixed.name} <span className="text-muted-foreground">· fixed for {categoryKind === "tequila" ? "tequila" : categoryKind === "cachaca" ? "cachaça" : categoryKind === "apple" ? "apple brandy" : "rhum agricole"}</span></p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {selected.map((item) => (
                <span key={item.name} className={CHIP}>
                  {item.name}{item.family ? <span className="text-muted-foreground">{item.family}</span> : null}
                  {shares ? (
                    <label className="inline-flex items-center gap-0.5">
                      <span className="sr-only">Share of {item.name}</span>
                      <input
                        aria-label={`Share of ${item.name}`} type="number" min={0} max={100} step={0.01} inputMode="decimal" placeholder="—"
                        className={cn(BARE_INPUT, "w-[34px] text-right tabular-nums")}
                        value={shareText[item.name] !== undefined && parseShare(shareText[item.name]) === (item.share ?? null) ? shareText[item.name] : (item.share === null || item.share === undefined ? "" : String(item.share))}
                        onChange={(event) => {
                          const typed = event.target.value;
                          setShareText((prev) => ({ ...prev, [item.name]: typed }));
                          const parsed = parseShare(typed);
                          onChange(selected.map((row) => (row.name === item.name ? { ...row, share: parsed ?? null } : row)));
                        }}
                      />
                      <span className="text-muted-foreground">%</span>
                    </label>
                  ) : null}
                  {item.isManual === false ? <span className="text-muted-foreground">from style</span>
                    : !(kind === "botanical" && isGinKind(categoryKind) && item.name.toLocaleLowerCase() === "juniper")
                      ? <button type="button" aria-label={`Remove ${item.name}`} className="text-muted-foreground hover:text-foreground" onClick={() => onChange(selected.filter((row) => row.name !== item.name))}><X className="size-3" aria-hidden="true" /></button>
                      : <span className="text-muted-foreground">fixed</span>}
                </span>
              ))}
              {kind === "rum_base" && !customBase ? (
                <>
                  {RUM_BASES.filter((base) => !selected.some((row) => row.name.toLocaleLowerCase() === base.toLocaleLowerCase())).map((base) => (
                    <button key={base} type="button" aria-label={base} className={ADD_CHIP} onClick={() => add(base)}>+ {base}</button>
                  ))}
                  <button type="button" aria-label="Other…" className={ADD_CHIP} onClick={() => setCustomBase(true)}>+ Other…</button>
                </>
              ) : (
                <>
                  <label className={cn(ADD_CHIP, "gap-1")}>
                    <span aria-hidden="true">+</span>
                    <input
                      aria-label={`Add ${labelFor(kind).toLowerCase()}`} list={`ingredient-${kind}-suggestions`} value={text} onChange={(event) => setText(event.target.value)}
                      onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); add(text); } }}
                      placeholder={placeholder} className={cn(BARE_INPUT, "w-[190px] border-0 text-muted-foreground focus:text-foreground")}
                    />
                  </label>
                  <datalist id={`ingredient-${kind}-suggestions`}>{suggestions.map((item) => <option key={item.name} value={item.name} />)}</datalist>
                  {text.trim() ? <button type="button" className="inline-flex h-[25px] items-center border border-foreground bg-foreground px-2.5 text-[12px] font-semibold leading-none text-background" onClick={() => add(text)}>Add</button> : null}
                </>
              )}
            </div>
            {shares && shareNote(selected) ? <p role="status" className="text-[11px] text-muted-foreground">{shareNote(selected)}</p> : null}
            {rejected ? <p role="alert" className="text-[12px] text-destructive">{rejected}</p> : null}
            {matching.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">{matching.map((item) => <button key={item.name} type="button" className={ADD_CHIP} onClick={() => add(item.name)}>+ {item.name}</button>)}</div>
            ) : null}
          </>
        )}
        {hiddenName ? <input type="hidden" name={hiddenName} value={JSON.stringify(selected)} /> : null}
      </div>
    );
  }

  return (
    <Box className={sheet ? "flex flex-col gap-2" : "flex flex-col gap-3 border border-border p-4"}>
      {sheet ? <span className={sheetLabel ? "text-[11px] uppercase tracking-[0.06em] text-muted-foreground" : "sr-only"}>{labelFor(kind)}</span> : <legend className="px-1 text-sm font-medium">{labelFor(kind)}</legend>}
      {fixedHere ? (
        <p className="text-sm">{fixed.name} <span className="text-muted-foreground">· fixed for {categoryKind === "tequila" ? "tequila" : categoryKind === "cachaca" ? "cachaça" : categoryKind === "apple" ? "apple brandy" : "rhum agricole"}</span></p>
      ) : (
        <>
          {selected.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {selected.map((item) => (
                <li key={item.name} className="flex items-center gap-2 border border-border px-2 py-1 text-sm">
                  {item.name}{item.family ? <span className="text-xs text-muted-foreground">{item.family}</span> : null}
                  {shares ? (
                    <span className="flex items-center gap-1">
                      <Input
                        aria-label={`Share of ${item.name}`}
                        type="number" min={0} max={100} step={0.01} inputMode="decimal" placeholder="—"
                        className="h-8 w-20 px-1.5 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        value={shareText[item.name] !== undefined && parseShare(shareText[item.name]) === (item.share ?? null) ? shareText[item.name] : (item.share === null || item.share === undefined ? "" : String(item.share))}
                        onChange={(event) => {
                          const text = event.target.value;
                          setShareText((prev) => ({ ...prev, [item.name]: text }));
                          const parsed = parseShare(text);
                          onChange(selected.map((row) => (row.name === item.name ? { ...row, share: parsed ?? null } : row)));
                        }}
                      />
                      <span className="text-xs text-muted-foreground">%</span>
                    </span>
                  ) : null}
                  {item.isManual === false ? <span className="text-xs text-muted-foreground">from style</span> : !(kind === "botanical" && isGinKind(categoryKind) && item.name.toLocaleLowerCase() === "juniper") ? <button type="button" aria-label={`Remove ${item.name}`} onClick={() => onChange(selected.filter((row) => row.name !== item.name))}><X className="size-3" aria-hidden="true" /></button> : <span className="text-xs text-muted-foreground">fixed</span>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">None selected.</p>}
          {shares && shareNote(selected) ? <p role="status" className="text-sm text-muted-foreground">{shareNote(selected)}</p> : null}
          {kind === "rum_base" && !customBase ? (
            <div className="flex flex-wrap gap-2">
              {RUM_BASES.map((base) => <Button key={base} type="button" size="sm" variant="outline" onClick={() => add(base)}>{base}</Button>)}
              <Button type="button" size="sm" variant="outline" onClick={() => setCustomBase(true)}>Other…</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Input aria-label={`Add ${labelFor(kind).toLowerCase()}`} list={`ingredient-${kind}-suggestions`} value={text} onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); add(text); } }}
                placeholder={kind === "maguey" ? "Espadín, Tobalá…" : kind === "rum_base" ? "Name the other base" : kind === "botanical" ? "Search or add a botanical" : kind === "gin_base" ? "Search or add a base" : kind === "distillate" ? "Type a fruit — Ugni Blanc, Apple, Apricot…" : "Apple, Ugni Blanc…"} className="max-w-xs" />
              <datalist id={`ingredient-${kind}-suggestions`}>{suggestions.map((item) => <option key={item.name} value={item.name} />)}</datalist>
              <Button type="button" size="sm" onClick={() => add(text)}>Add</Button>
            </div>
          )}
          {rejected ? <p role="alert" className="text-sm text-destructive">{rejected}</p> : null}
          {(kind === "botanical" || kind === "gin_base") && text.trim() ? (
            <div className="flex flex-wrap gap-2">{suggestions.filter((item) => item.name.toLocaleLowerCase().includes(text.trim().toLocaleLowerCase()) && !selected.some((row) => row.name.toLocaleLowerCase() === item.name.toLocaleLowerCase())).slice(0, 12).map((item) => <Button key={item.name} type="button" size="sm" variant="outline" onClick={() => add(item.name)}>{item.name}</Button>)}</div>
          ) : null}
        </>
      )}
      {hiddenName ? <input type="hidden" name={hiddenName} value={JSON.stringify(selected)} /> : null}
    </Box>
  );
}
