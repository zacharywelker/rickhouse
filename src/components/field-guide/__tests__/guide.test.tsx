import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import { GuideGallery } from "../gallery";
import { GuideConnections, GuideFactComparison } from "../connections";
import {
  GrainRecipe,
  GuideComposition,
  GuideOrigins,
  GuidePinnedConnections,
} from "../composition";
import { GuideOpinion } from "../opinion";
import { TapNote } from "../tap-note";
import type { expressionLinks } from "@/lib/expressions/queries";
vi.mock("@/components/bottles/photo-plate", () => ({
  PhotoPlate: ({ path }: { path: string }) => <span data-photo={path} />,
}));

const links: Awaited<ReturnType<typeof expressionLinks>> = {
  distilleries: [
    {
      id: 1,
      name: "Kentucky distillery",
      slug: "ky",
      amount: "70",
      state: "Kentucky",
      country: "US",
    },
    {
      id: 2,
      name: "Indiana distillery",
      slug: "in",
      amount: "30",
      state: "Indiana",
      country: "US",
    },
  ],
  mashbills: [
    {
      id: 1,
      name: "75% Corn · 21% Rye · 4% Malted Barley",
      slug: null,
      amount: "70",
      recipe: "75% Corn · 21% Rye · 4% Malted Barley",
      distilleryId: 1,
      grains: [
        { grain: "Corn", percent: "75" },
        { grain: "Rye", percent: "21" },
        { grain: "Malted Barley", percent: "4" },
      ],
    },
    {
      id: 2,
      name: "60% Corn",
      slug: null,
      amount: "30",
      recipe: "60% Corn",
      distilleryId: 2,
      grains: [{ grain: "Corn", percent: "60" }],
      isPartial: true,
    },
  ],
  finishes: [
    {
      id: 1,
      name: "Port",
      slug: "port",
      amount: "8",
      share: "70",
      mashbills: [{ mashbillId: 1, share: "70" }],
    },
  ],
  unfinished: [{ mashbillId: 2, share: "30" }],
  ingredients: [],
};
describe("field guide reading components", () => {
  it("provides empty-photo fallback and selectable thumbnails without saved-order controls", () => {
    expect(
      renderToStaticMarkup(
        <GuideGallery title="Bottle" category="Bourbon" photos={[]} />,
      ),
    ).toContain("No photo yet");
    const root = parse(
      renderToStaticMarkup(
        <GuideGallery
          title="Bottle"
          category="Bourbon"
          photos={[1, 2].map((n) => ({
            key: String(n),
            filePath: `${n}.png`,
            thumbPath: null,
            isCutout: true,
          }))}
        />,
      ),
    );
    expect(
      root.querySelectorAll('button[aria-label^="Show photo"]'),
    ).toHaveLength(2);
    expect(root.querySelector('button[aria-pressed="true"]')).not.toBeNull();
  });
  it("keeps unnamed recipes as grains, named secrets qualified, and partial shares unknown", () => {
    const root = parse(
      renderToStaticMarkup(<GrainRecipe mashbill={links.mashbills[0]!} />),
    );
    expect(root.querySelectorAll('a[href="/mashbills/1"]')).toHaveLength(1);
    expect(root.querySelector('a[href="/mashbills/1"]')!.textContent).toContain(
      "75% Corn",
    );
    expect(root.querySelectorAll(".fg-grain-labels span")).toHaveLength(3);
    const secret = renderToStaticMarkup(
      <GrainRecipe
        mashbill={{ ...links.mashbills[0]!, name: "Secret #2", isSecret: true }}
      />,
    );
    expect(secret).toContain("Secret #2");
    expect(secret).toContain("proportions inferred");
    const partial = parse(
      renderToStaticMarkup(<GrainRecipe mashbill={links.mashbills[1]!} />),
    );
    expect(partial.textContent).toContain("40% undisclosed");
    expect(partial.querySelector('a[href="/mashbills/2"]')).not.toBeNull();
    const unknown = parse(
      renderToStaticMarkup(
        <GrainRecipe mashbill={{ ...links.mashbills[0]!, grains: [] }} />,
      ),
    );
    expect(unknown.querySelector('a[href="/mashbills/1"]')!.textContent).toBe(
      "Mashbill not recorded",
    );
  });
  it("keeps finish pairs on their component and never assigns label age to components", () => {
    const root = parse(
      renderToStaticMarkup(
        <GuideComposition
          links={links}
          shelf={[]}
          fieldGroup="whiskey"
          age="6 years"
          ingredientsLabel="Ingredients"
        />,
      ),
    );
    const components = root.querySelectorAll(".fg-component");
    expect(components).toHaveLength(2);
    expect(components[0]!.textContent).toContain("Kentucky");
    expect(components[0]!.textContent).toContain(
      "Port · 8 months · 70% of blend",
    );
    expect(components[1]!.textContent).toContain("Unfinished · 30% of blend");
    expect(components[1]!.textContent).not.toContain("Port");
    expect(
      components.every((c) =>
        c.textContent.includes("Component age not recorded"),
      ),
    ).toBe(true);
  });
  it("does not invent rum ingredient proportions or describe rum as a mashbill", () => {
    const html = renderToStaticMarkup(
      <GuideComposition
        links={{
          ...links,
          mashbills: [],
          finishes: [],
          unfinished: [],
          ingredients: [
            {
              id: 3,
              name: "Molasses",
              kind: "rum_base",
              family: null,
              isManual: false,
              share: null,
              slug: null,
              amount: null,
            },
            {
              id: 4,
              name: "Sugarcane juice",
              kind: "rum_base",
              family: null,
              isManual: false,
              share: null,
              slug: null,
              amount: null,
            },
          ],
        }}
        shelf={[]}
        fieldGroup="rum"
        age="NAS"
        ingredientsLabel="Bases"
      />,
    );
    expect(html).toContain("Molasses");
    expect(html).toContain("Sugarcane juice");
    const root = parse(html);
    expect(root.querySelector('a[href="/ingredients/3"]')!.textContent).toBe(
      "Molasses",
    );
    expect(root.querySelector('a[href="/ingredients/4"]')!.textContent).toBe(
      "Sugarcane juice",
    );
    expect(html).not.toContain("Mashbill");
  });
  it("comparison rows are explicit navigation links with complete names and unbroken barrel phrases", () => {
    const bottles = [1, 2, 3].map((id) => ({
      id,
      expressionId: id,
      brand: "Full Brand",
      name: "Original Single Barrel",
      barrelNumber: "097",
      proof: "93",
      average: "7.5",
      status: "owned",
      fillPct: 100,
      distilleryIds: [],
      mashbillIds: [],
      ingredientIds: [],
      places: [],
      components: [],
      finishIds: [],
      ageMonths: null,
      pricePaid: null,
    }));
    const root = parse(
      renderToStaticMarkup(
        <GuideConnections bottles={bottles} reason="Same recorded mashbill" />,
      ),
    );
    expect(root.querySelectorAll('a[href^="/bottles/"]')).toHaveLength(2);
    expect(root.textContent).toContain("View all 3");
    expect(root.textContent).toContain("Open bottle");
    expect(root.querySelector(".fg-phrase")!.textContent).toBe("Barrel 097");
  });
  it("states the opinion population, includes unrated flavors, and links to the journal", () => {
    const html = renderToStaticMarkup(
      <GuideOpinion
        scope="vintage"
        notes={[
          {
            id: 9,
            bottleId: 3,
            tastedOn: "2026-12-01",
            rating: "8",
            tags: ["oak"],
            overall: null,
            nose: null,
            palate: null,
            finish: null,
          },
          {
            id: 10,
            bottleId: 4,
            tastedOn: "2026-12-02",
            rating: null,
            tags: ["cherry"],
            overall: null,
            nose: null,
            palate: null,
            finish: null,
          },
        ]}
      />,
    );
    expect(html).toContain("same vintage");
    expect(html).toContain("8.0");
    expect(html).toContain("cherry");
    expect(html).toContain("/journal?sel=9");
  });
  it("orders label trends oldest to newest even when their query returns descending notes", () => {
    const root = parse(
      renderToStaticMarkup(
        <GuideOpinion
          scope="label"
          notes={[
            {
              id: 2,
              bottleId: 1,
              tastedOn: "2026-12-08",
              rating: "8",
              tags: [],
              overall: null,
              nose: null,
              palate: null,
              finish: null,
            },
            {
              id: 1,
              bottleId: 1,
              tastedOn: "2026-12-01",
              rating: "4",
              tags: [],
              overall: null,
              nose: null,
              palate: null,
              finish: null,
            },
          ]}
        />,
      ),
    );
    expect(root.querySelector(".fg-chart-dates span")!.textContent).toContain(
      "Dec 1",
    );
  });
  it("separates flavor ingredients from rum bases", () => {
    const ingredients = ["rum_base", "flavor"].map((kind, i) => ({
      id: i + 1,
      name: i ? "Coconut" : "Molasses",
      kind,
      family: null,
      isManual: false,
      share: null,
      slug: null,
      amount: null,
    }));
    const root = parse(
      renderToStaticMarkup(
        <GuideComposition
          links={{ ...links, distilleries: [], mashbills: [], ingredients }}
          shelf={[]}
          fieldGroup="rum"
          age="NAS"
          ingredientsLabel="Bases"
        />,
      ),
    );
    const groups = root.querySelectorAll(".fg-ingredients");
    expect(
      groups
        .find((g) => g.textContent.includes("Coconut"))!
        .querySelector(".fg-caption")!.textContent,
    ).toBe("Flavors");
  });
  const candidate = {
    id: 8,
    expressionId: 8,
    brand: "Match",
    name: "Bourbon",
    barrelNumber: null,
    proof: "100",
    average: "8",
    status: "owned",
    fillPct: 100,
    distilleryIds: [1],
    mashbillIds: [],
    ingredientIds: [],
    places: ["kentucky|us"],
    components: [],
    finishIds: [],
    ageMonths: null,
    pricePaid: null,
    inferredDistilleryIds: [1],
  };
  it("makes proof and bonded designations expandable shelf comparisons", () => {
    const shelf = [
      candidate,
      { ...candidate, id: 9, isBottledInBond: true },
      { ...candidate, id: 10, status: "killed", isBottledInBond: true },
    ];
    const proof = parse(
      renderToStaticMarkup(
        <GuideFactComparison shelf={shelf} proof="100" bottleId={8} />,
      ),
    );
    expect(proof.querySelector("summary")!.textContent).toBe("100 proof");
    expect(proof.querySelectorAll('a[href^="/bottles/"]')).toHaveLength(1);
    const bond = parse(
      renderToStaticMarkup(<GuideFactComparison shelf={shelf} bond />),
    );
    expect(bond.querySelector("summary")!.textContent).toBe("Bottled in Bond");
    expect(bond.querySelectorAll('a[href^="/bottles/"]')).toHaveLength(1);
  });
  it("qualifies inferred producers on either side of a match", () => {
    const html = renderToStaticMarkup(
      <GuideOrigins
        links={{ ...links, distilleries: [links.distilleries[0]!] }}
        shelf={[candidate]}
      />,
    );
    expect(html).toContain("producer inferred on this bottle");
    const inferred = renderToStaticMarkup(
      <GuideOrigins
        links={{
          ...links,
          distilleries: [{ ...links.distilleries[0]!, inferred: true }],
        }}
        shelf={[candidate]}
      />,
    );
    expect(inferred).toContain("Same inferred producer reference");
  });
  it("offers producer comparisons for small blends without recorded mashbills", () => {
    const html = renderToStaticMarkup(
      <GuideComposition
        links={{ ...links, mashbills: [] }}
        shelf={[candidate]}
        fieldGroup="whiskey"
        age="NAS"
        ingredientsLabel="Ingredients"
      />,
    );
    expect(html).toContain("Compare bottles");
  });
  it("offers place comparisons for undisclosed components in large blends", () => {
    const distilleries = Array.from({ length: 4 }, (_, n) => ({
      ...links.distilleries[0]!,
      id: n + 1,
      name: "Undisclosed",
      undisclosed: true,
    }));
    const html = renderToStaticMarkup(
      <GuidePinnedConnections
        links={{ ...links, distilleries, mashbills: [] }}
        shelf={[candidate]}
      />,
    );
    expect(html).toContain("Same recorded place");
    expect(html).toContain("Open bottle");
  });
});

describe("TapNote", () => {
  it("renders a focusable value that carries its note", () => {
    const html = renderToStaticMarkup(<TapNote note="x" mark>112.3</TapNote>);
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('data-note="x"');
    expect(html).toContain("fg-asterisk");
  });
  it("shows no asterisk unless marked", () => {
    expect(renderToStaticMarkup(<TapNote note="x">112.3</TapNote>)).not.toContain("fg-asterisk");
  });
  it("keeps the proof comparison beside the note, never inside it", () => {
    const root = parse(
      renderToStaticMarkup(
        <div className="fg-specs">
          <GuideFactComparison shelf={[]} proof="112" />
          <TapNote mark note="x">{null}</TapNote>
        </div>,
      ),
    );
    expect(root.querySelectorAll("details")).toHaveLength(1);
    expect(root.querySelector(".fg-note")!.querySelector("details")).toBeNull();
    expect(root.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(root.querySelector(".fg-note .sr-only")!.text).toBe("Only this bottle");
    expect(root.querySelector(".fg-note")!.hasAttribute("aria-label")).toBe(false);
  });
});
