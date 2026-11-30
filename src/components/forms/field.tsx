"use client";

import * as React from "react";
import { MaybeMoney, useMoneyStep } from "@/components/currency-context";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StopSlider } from "@/components/forms/stop-slider";
import { SizeField } from "@/components/forms/size-field";
import { Textarea } from "@/components/ui/textarea";
import { ReferenceCombobox } from "@/components/admin/reference-combobox";
import { descendantsOf } from "@/lib/admin/tree";
import { ChipMenu } from "@/components/sheet/chip-menu";
import { capDecimals, padDecimals } from "@/lib/decimals";
import { cn } from "@/lib/utils";
import type { FieldSpec, Option } from "@/lib/admin/types";
import type { FieldValue } from "@/lib/forms/values";

/**
 * Renders one field from its spec. Shared by the configuration dialogs and
 * the larger expression and bottle forms, so a field behaves the same
 * everywhere it appears.
 */
/** Widths for fields that sit side by side on a line; see `FieldWidth`. */
const FIELD_WIDTHS: Record<NonNullable<FieldSpec["width"]>, string> = {
  auto: "w-auto",
  xxs: "w-24",
  xs: "w-28",
  sm: "w-40",
  md: "w-52",
  lg: "w-full sm:w-60",
};

export function Field({
  spec,
  idPrefix,
  value,
  onChange,
  error,
  options,
  onOptionCreated,
  excludeId,
  suggestions,
  locked = false,
  onUnlock,
  chip = false,
  swatch,
  chipLabel,
}: {
  spec: FieldSpec;
  idPrefix: string;
  value: FieldValue;
  onChange: (value: FieldValue) => void;
  error?: string | undefined;
  options?: Option[];
  onOptionCreated?: (option: Option) => void;
  /** For self-referencing pickers: the row being edited. */
  excludeId?: number | undefined;
  /**
   * Text fields only: your own past values, offered as you type. A native
   * datalist, so it works the same with a keyboard, a screen reader and a
   * phone's suggestion bar, and never stops you typing something new.
   */
  suggestions?: string[] | undefined;
  /** Text fields only: greyed out and read-only, though still submitted so nothing saved is lost. */
  locked?: boolean;
  /** With `locked`: called when the field is triple-clicked, to make it editable again. */
  onUnlock?: () => void;
  /** The data-sheet look: no visible label above (it stays for screen readers), and a reference or a size as a chip. */
  chip?: boolean;
  /** With `chip`, on a reference: the colour square before the chosen value. */
  swatch?: string | undefined;
  /** With `chip`, on a reference: a dim name before the chosen value. */
  chipLabel?: string | undefined;
}) {
  const moneyStep = useMoneyStep();
  const inputId = `${idPrefix}-${spec.name}`;
  const required = "required" in spec && spec.required === true;
  // The error text's id: the control names it with aria-describedby, so it is read with the field, not as a stray message.
  const errorId = `${inputId}-error`;
  const described = {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    "aria-required": required ? true : undefined,
  } as const;

  return (
    <div
      className={cn(
        // In the data sheet the chip is the whole field (its label is for screen readers), so there is no gap to leave for the label.
        "flex flex-col",
        chip ? "gap-0" : "gap-1.5",
        chip && spec.kind === "textarea" ? "w-full basis-full" : chip ? "w-auto" : spec.width ? FIELD_WIDTHS[spec.width] : spec.span === "half" ? "sm:col-span-1" : "col-span-full",
      )}
    >
      {/* The asterisk sits outside the <label> so the label's text is exactly
          the field name, for screen readers and for tests. */}
      <div className={cn("flex items-center gap-1", chip && "sr-only")}>
        <Label id={`${inputId}-label`} htmlFor={inputId} className={chip ? "sr-only" : undefined}>
          {spec.label}
        </Label>
        {required && !chip ? (
          <span aria-hidden="true" className="text-sm text-destructive">
            *
          </span>
        ) : null}
      </div>

      {spec.kind === "number" && spec.presets ? (
        <SizeField
          id={inputId}
          name={spec.name}
          value={value}
          onChange={onChange}
          presets={spec.presets}
          blankLabel={spec.blankLabel}
          error={error}
          chip={chip}
        />
      ) : null}

      {(spec.kind === "text" || spec.kind === "number" || spec.kind === "date") && !(spec.kind === "number" && spec.presets) ? (
        <MaybeMoney money={spec.kind === "number" && spec.money === true}>
        <Input
          id={inputId}
          name={spec.name}
          type={spec.kind === "number" ? "number" : spec.kind === "date" ? "date" : "text"}
          value={String(value ?? "")}
          onChange={(e) => onChange(spec.kind === "number" && spec.money ? capDecimals(e.target.value, 2) : e.target.value)}
          onBlur={
            spec.kind === "number" && spec.money
              ? () => {
                  const text = String(value ?? "");
                  const padded = padDecimals(text, 2);
                  if (padded !== text) onChange(padded);
                }
              : undefined
          }
          placeholder={"placeholder" in spec ? spec.placeholder : undefined}
          readOnly={locked}
          aria-readonly={locked || undefined}
          title={locked ? "Triple-click to edit" : undefined}
          onClick={locked && onUnlock ? (e) => e.detail >= 3 && onUnlock() : undefined}
          {...described}
          className={cn(
            error && "border-destructive",
            spec.kind === "number" && spec.money && "pl-8",
            locked && "cursor-not-allowed bg-muted text-muted-foreground",
          )}
          {...(spec.kind === "number" ? { min: spec.min, max: spec.max, step: spec.money ? moneyStep : (spec.step ?? 1) } : {})}
          {...(spec.kind === "text" && suggestions && suggestions.length > 0
            ? { list: `${inputId}-suggestions`, autoComplete: "off" }
            : {})}
        />
        </MaybeMoney>
      ) : null}
      {spec.kind === "text" && suggestions && suggestions.length > 0 ? (
        <datalist id={`${inputId}-suggestions`}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}

      {spec.kind === "textarea" ? (
        <Textarea
          id={inputId}
          name={spec.name}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder={spec.placeholder}
          {...described}
          className={cn(error && "border-destructive")}
        />
      ) : null}

      {spec.kind === "select" ? (
        <select
          id={inputId}
          name={spec.name}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          {...described}
          className={cn(
            "h-10 border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            error && "border-destructive",
          )}
        >
          {spec.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : null}

      {spec.kind === "slider" && chip ? (
        // The data-sheet look: the stops are a short list, so they are the sheet's own menu (the first stop is "not stated").
        <ChipMenu id={inputId} name={spec.name} label={spec.label} value={String(value ?? "")} options={spec.options} onChange={onChange} error={error} />
      ) : null}

      {spec.kind === "slider" && !chip ? (
        <StopSlider
          id={inputId}
          name={spec.name}
          label={spec.label}
          stops={spec.options}
          value={String(value ?? "")}
          onChange={onChange}
          invalid={error !== undefined}
          look={spec.look}
        />
      ) : null}

      {spec.kind === "checkbox" ? (
        <div className="flex h-10 items-center gap-2">
          <Checkbox
            id={inputId}
            checked={value === true}
            onCheckedChange={(checked) => onChange(checked === true)}
          />
          <input type="hidden" name={spec.name} value={value === true ? "on" : ""} />
          <Label htmlFor={inputId} className="cursor-pointer text-foreground">
            {spec.help ?? spec.label}
          </Label>
        </div>
      ) : null}

      {spec.kind === "reference" ? (
        <>
          <ReferenceCombobox
            id={inputId}
            labelledBy={`${inputId}-label`}
            resource={spec.resource}
            options={options ?? []}
            value={typeof value === "string" && value !== "" ? Number(value) : null}
            onChange={(next) => onChange(next === null ? "" : String(next))}
            onOptionCreated={onOptionCreated ?? (() => undefined)}
            {...(spec.excludeSelfAndDescendants && excludeId !== undefined
              ? {
                  excludeIds: descendantsOf(
                    (options ?? []).map((o) => ({ id: o.value, parentId: o.parentId })),
                    excludeId,
                  ),
                }
              : {})}
            invalid={error !== undefined}
            required={required}
            describedBy={errorId}
            chip={chip}
            swatch={swatch}
            chipLabel={chipLabel}
            {...(chip ? { placeholder: chipLabel ? "Select" : spec.label } : {})}
          />
          <input type="hidden" name={spec.name} value={String(value ?? "")} />
        </>
      ) : null}

      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : spec.help && spec.kind !== "checkbox" && !chip ? (
        <p className="text-xs text-muted-foreground">{spec.help}</p>
      ) : null}
    </div>
  );
}

export { initialFieldValues, type FieldValue } from "@/lib/forms/values";
