"use client";

import * as React from "react";
import type { CatalogHit } from "@/app/(app)/bottles/add/actions";
import { LabelSearchBox } from "../label-search-box";
import { useLabelSearch } from "./use-label-search";

/** A self-contained label search for Change label: its own query, chips and results, in the sheet look. */
export function LabelSearchPanel({ onPick, allowNew }: { onPick: (hit: CatalogHit) => void; allowNew: boolean }) {
  const s = useLabelSearch(true);
  return (
    <LabelSearchBox
      query={s.query}
      onQueryChange={s.setQuery}
      categoryId={s.categoryId}
      onCategoryChange={s.setCategoryId}
      search={s.search}
      searching={s.searching}
      newLabelText="New label"
      onPick={onPick}
      onNew={() => {}}
      allowNew={allowNew}
      sheet
    />
  );
}
