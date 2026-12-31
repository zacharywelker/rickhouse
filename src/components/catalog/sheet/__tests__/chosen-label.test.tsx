import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it } from "vitest";
import { ChosenLabel } from "../chosen-label";
import type { CatalogLabel } from "@/lib/expressions/catalog";

const label = (mashbills: CatalogLabel["mashbills"]): CatalogLabel => ({
  id: 1, brand: "Brand", name: "Label", category: "Bourbon", proof: null, age: null, sizeMl: 750, bottles: 0,
  distilleries: [{ name: "Plain Distillery", inferred: false }],
  mashbills, finishes: [], values: {}, links: { distilleries: [], mashbills: [], finishes: [], ingredients: [] }, photos: [],
});
const mashbills = [{ name: "75% Corn · 25% Rye", inferred: true }, { name: "Generic Bourbon", inferred: false }];

describe("ChosenLabel mashbills", () => {
  for (const sheet of [true, false]) {
    it(`wraps only an inferred mashbill in Inferred (${sheet ? "sheet" : "form"})`, () => {
      const root = parse(renderToStaticMarkup(<ChosenLabel label={label(mashbills)} editing={false} sheet={sheet} />));
      const marked = root.querySelectorAll(".text-inferred");
      expect(marked.map((m) => m.textContent.replace("Inferred", ""))).toEqual(["75% Corn · 25% Rye"]);
      expect(marked[0]!.querySelectorAll('[role="tooltip"]').map((t) => t.textContent)).toEqual(["Inferred"]);
      expect(root.textContent).toContain("75% Corn · 25% Rye");
      expect(root.textContent).toContain("; Generic Bourbon");
    });
  }
});
