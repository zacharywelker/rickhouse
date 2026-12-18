"use client";

import * as React from "react";
import { ColaApprovals, type ColaView } from "@/components/expressions/cola-approvals";
import { OTHER_NAME_COLUMNS, otherNameRows, RELEASE_COLUMNS } from "@/components/expressions/label-list-columns";
import { RowListEditor } from "@/components/expressions/row-list-editor";
import { VintageDefaultsNote } from "@/components/expressions/vintage-defaults-note";
import { otherNamesRowsText, parseOtherNames } from "@/lib/other-names";
import type { ReleaseRow } from "@/lib/releases";
import type { FieldGroup } from "@/db/schema";

/** What an existing label's open zone shows below its rows, as the label's edit page loads it. */
export type ExistingLabelData = {
  /** Older names, one per line, as `otherNamesText` writes them. */
  otherNames: string;
  /** Vintages, as `releaseRow` shapes them. */
  releases: ReleaseRow[];
  /** By release id: what removing it would affect. */
  releaseImpact: Record<string, string>;
  colas: ColaView[];
  colaLookup: boolean;
  distilleryMatches: Record<string, { name: string; slug: string }>;
  /** The proofs the label's bottles carry, for a cask-strength label's range. */
  bottleProofs: string[];
};

const HEADING = "text-[13px] font-bold";
const NOTE = "mt-0.5 text-[12px] text-muted-foreground";

/**
 * The sections of an existing label's open zone: Other / old names and Vintages (rows that travel with the label's save as the
 * hidden `otherNames` and `releases` fields, exactly as the label form sends them), and Label approvals (TTB approvals, saved as
 * they are added, whatever Save does). `onEdit` is told when a row list changes, so the label counts as edited.
 */
export function ExistingLabelSections({
  data,
  expressionId,
  brandName,
  group,
  labelValues,
  errors,
  onEdit,
}: {
  data: ExistingLabelData;
  expressionId: number;
  brandName: string;
  group: FieldGroup;
  labelValues: Record<string, unknown>;
  errors: Record<string, string>;
  onEdit: () => void;
}) {
  return (
    <>
      <section className="flex flex-col gap-2">
        <div>
          <h3 className={HEADING}>Other / old names</h3>
          <p className={NOTE}>Names this label has gone by. A bottle can say which version it is, and a search finds the label under any of them.</p>
        </div>
        <RowListEditor
          name="otherNames"
          idPrefix="expression-otherName"
          addLabel="Add an older name"
          columns={OTHER_NAME_COLUMNS}
          sheet
          initialRows={otherNameRows(parseOtherNames(data.otherNames).names)}
          toText={otherNamesRowsText}
          onChange={onEdit}
          error={errors.otherNames}
        />
      </section>
      {["vodka", "amaro", "liqueur"].includes(group) ? null : (
        <section className="flex flex-col gap-2">
          <div>
            <h3 className={HEADING}>Vintages</h3>
            <p className={NOTE}>
              Batches or yearly editions of this label. A bottle can say which one it is, and takes its proof, age and MSRP unless the bottle says
              otherwise. Leave a box blank to use the label&apos;s.
            </p>
          </div>
          <RowListEditor
            name="releases"
            idPrefix="expression-release"
            addLabel="Add a vintage"
            columns={RELEASE_COLUMNS}
            sheet
            sheetBreakAfter="proof"
            initialRows={data.releases}
            toText={(rows) => JSON.stringify(rows)}
            removeWarning={(row) => data.releaseImpact[row.id ?? ""] ?? null}
            onChange={onEdit}
            error={errors.releases}
          />
          <VintageDefaultsNote label={labelValues} />
        </section>
      )}
      <ColaApprovals
        mode="label"
        sheet
        expressionId={expressionId}
        brandName={brandName}
        colas={data.colas}
        lookupEnabled={data.colaLookup}
        distilleryMatches={data.distilleryMatches}
      />
    </>
  );
}
