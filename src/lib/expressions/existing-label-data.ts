import "server-only";
import type { ExistingLabelData } from "@/components/catalog/sheet/existing-label-sections";
import { colaLookupEnabled, colasForExpression, distilleriesByPermit } from "@/lib/cola/store";
import { otherNamesText } from "@/lib/other-names";
import { expressionOtherNames } from "@/lib/other-names-store";
import { releaseRow } from "@/lib/releases";
import { expressionReleaseList, releaseRemovalImpact } from "@/lib/releases-store";
import { labelBottleProofs } from "./queries";

/** What the open label zone of an existing label shows below its rows: older names, vintages, TTB approvals. */
export async function existingLabelData(expressionId: number, ownerId: number): Promise<ExistingLabelData> {
  const [colas, otherNames, releases, releaseImpact, bottleProofs] = await Promise.all([
    colasForExpression(expressionId, ownerId),
    expressionOtherNames(expressionId),
    expressionReleaseList(expressionId),
    releaseRemovalImpact(expressionId),
    labelBottleProofs(expressionId, ownerId),
  ]);
  const distilleryMatches = await distilleriesByPermit(ownerId, colas.map((cola) => cola.permitNumber));
  return {
    otherNames: otherNamesText(otherNames),
    releases: releases.map(releaseRow),
    releaseImpact,
    colas,
    colaLookup: colaLookupEnabled(),
    distilleryMatches,
    bottleProofs,
  };
}
