import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import { GuideGallery } from "../gallery";
import { GuideFactComparison } from "../fact-comparison";
import { GuideComparison } from "../comparison";
import { GuideSelectionProvider } from "../selection";
import {
  GrainRecipe,
  GuideComposition,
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
      inferred: false,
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
      inferred: false,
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
    expect(unknown.querySelector('a[href="/mashbills/1"]')!.textContent).toBe("—");
    expect(unknown.querySelector('a[href="/mashbills/1"]')!.getAttribute("aria-label")).toBe("Mashbill not recorded");
  });
  it("shows the stored style as one quiet line, and nothing when it is unknown or missing", () => {
    const base = links.mashbills[0]!;
    const style = (mashbill: typeof base) =>
      [...parse(renderToStaticMarkup(<GrainRecipe mashbill={mashbill} />)).querySelectorAll("p.fg-muted")].map((p) => p.textContent);
    expect(style({ ...base, assigned: { family: "rye-recipe-bourbon", style: "medium-rye" } })).toEqual(["Rye-recipe Bourbon · Medium rye"]);
    expect(style({ ...base, isGeneric: true, assigned: { family: "wheated-bourbon", style: null } })).toEqual(["Wheated Bourbon"]);
    expect(style({ ...base, isSecret: true, assigned: { family: "corn", style: null } })).toEqual(["Secret recipe", "Corn"]);
    expect(style({ ...base, assigned: { family: "unknown", style: null } })).toEqual([]);
    expect(style(base)).toEqual([]);
  });
  it("stripes a recipe only when the label marks it inferred, with one quiet note and no visible word", () => {
    const base = links.mashbills[0]!;
    const note = "Mashbill identified from outside the label";
    const visible = (html: string) =>
      html.replace(/<span id="[^"]*" role="note"[^>]*>.*?<\/span>/g, "").replace(/ data-note="[^"]*"/g, "").replace(/ class="[^"]*"/g, "");
    const html = renderToStaticMarkup(<GrainRecipe mashbill={{ ...base, inferred: true }} />);
    const root = parse(html);
    expect(root.querySelectorAll(".fg-grain-bar.fg-inferred")).toHaveLength(1);
    expect(root.querySelectorAll('[role="note"]').map((n) => n.textContent)).toEqual([note]);
    expect(root.querySelectorAll('.fg-note[tabindex="0"]')).toHaveLength(1);
    expect(visible(html).toLowerCase()).not.toContain("inferred");
    // Secret, Generic and Partial say nothing about how the recipe was found out.
    for (const flag of [{ isSecret: true }, { isGeneric: true }, { isPartial: true }]) {
      const plain = renderToStaticMarkup(<GrainRecipe mashbill={{ ...base, ...flag, inferred: false }} />);
      expect(plain).not.toContain("fg-inferred");
      expect(plain).not.toContain('role="note"');
    }
  });
  it("shows an inferred mashbill without grains as one quiet Inferred line carrying the note, after the style", () => {
    const base = { ...links.mashbills[0]!, grains: [], isGeneric: true, inferred: true, assigned: { family: "wheated-bourbon" as const, style: null } };
    const root = parse(renderToStaticMarkup(<GrainRecipe mashbill={base} />));
    expect(root.querySelectorAll(".fg-grain-bar")).toHaveLength(0);
    const lines = root.querySelectorAll("p.fg-muted");
    expect(lines.map((p) => p.textContent.replace("Mashbill identified from outside the label", ""))).toEqual(["Wheated Bourbon", "Inferred"]);
    expect(lines[1]!.querySelectorAll('[role="note"]').map((n) => n.textContent)).toEqual(["Mashbill identified from outside the label"]);
    expect(lines[1]!.querySelectorAll('.fg-note[tabindex="0"]')).toHaveLength(1);
    // A Secret with no proportions: its line says so, and "Inferred" follows only when the label marks it.
    const secret = { ...base, isGeneric: false, isSecret: true, assigned: undefined };
    for (const inferred of [true, false]) {
      const lines = parse(renderToStaticMarkup(<GrainRecipe mashbill={{ ...secret, inferred }} />)).querySelectorAll("p.fg-muted").map((p) => p.textContent.replace("Mashbill identified from outside the label", ""));
      expect(lines).toEqual(inferred ? ["Secret recipe · proportions undisclosed", "Inferred"] : ["Secret recipe · proportions undisclosed"]);
    }
    // Stated, the same recipe has no such line.
    const stated = parse(renderToStaticMarkup(<GrainRecipe mashbill={{ ...base, inferred: false }} />));
    expect(stated.textContent).not.toContain("Inferred");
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
    brand: "Match",
    name: "Bourbon",
    barrelNumber: null,
    proof: "100",
    average: "8",
    status: "owned",
    fillPct: 100,
      ingredientIds: [],
    components: [],
    finishIds: [],
    ageMonths: null,
    pricePaid: null,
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
  describe("comparison", () => {
    const focus = {
      id: 1,
      components: [
        { distilleryId: 1, grains: [{ grain: "Corn", percent: 75 }, { grain: "Rye", percent: 25 }] },
        { distilleryId: 2, grains: [{ grain: "Corn", percent: 100 }] },
      ],
      ageMonths: { min: 72, max: 72 },
      finishIds: [],
      proof: 100,
      pricePaid: null,
      rating: null,
    };
    const like = {
      ...candidate,
      components: [{ distilleryId: 2, grains: [{ grain: "Corn", percent: 100 }] }],
      ageMonths: null,
    };
    const provide = (
      initial: Parameters<typeof GuideSelectionProvider>[0]["initial"],
      child: React.ReactNode,
    ) => (
      <GuideSelectionProvider initial={initial}>{child}</GuideSelectionProvider>
    );
    const composition = (initial?: Parameters<typeof GuideSelectionProvider>[0]["initial"]) =>
      parse(
        renderToStaticMarkup(
          provide(
            initial,
            <GuideComposition
              links={links}
              shelf={[like]}
              focus={focus}
              fieldGroup="whiskey"
              age="6 years"
              ingredientsLabel="Ingredients"
            />,
          ),
        ),
      );
    it("marks the selected component with the muted bar and names it in the heading", () => {
      const root = composition({ target: { kind: "component", index: 1 } });
      const parts = root.querySelectorAll(".fg-component");
      expect(parts[1]!.classList.contains("fg-sel")).toBe(true);
      expect(parts[0]!.classList.contains("fg-sel")).toBe(false);
      const heading = renderToStaticMarkup(
        <GuideComparison
          focus={focus}
          shelf={[like]}
          target={{ kind: "component", index: 1 }}
          pick={null}
          exact={false}
          focusName="Guide Test Bourbon"
        />,
      );
      expect(parse(heading).querySelector("h2")!.textContent).toContain("matching component 2");
    });
    it("offers the Finish group chip when every finish is assigned to a component", () => {
      const root = parse(
        renderToStaticMarkup(
          provide(
            undefined,
            <GuideComposition
              links={links}
              shelf={[{ ...like, finishIds: [1] }]}
              focus={{ ...focus, finishIds: [1] }}
              fieldGroup="whiskey"
              age="6 years"
              ingredientsLabel="Ingredients"
            />,
          ),
        ),
      );
      const chips = root.querySelectorAll('.fg-like[aria-label$="like this: Finish"]');
      expect(chips).toHaveLength(1);
      expect(root.querySelector(".fg-finish-lines.fg-finish-lines")!.textContent).toContain("Port");
    });
    it("compares all components by default for a blend", () => {
      const root = composition();
      expect(root.querySelector(".fg-all-chip")!.getAttribute("aria-pressed")).toBe("true");
      expect(root.querySelectorAll(".fg-sel")).toHaveLength(0);
    });
    it("shows a chosen finish instead of a component, and names it", () => {
      const root = composition({ pick: { kind: "finish", id: 1 } });
      expect(root.querySelectorAll(".fg-component.fg-sel")).toHaveLength(0);
      expect(root.querySelector(".fg-finish-lines li.fg-sel")!.textContent).toContain("Port");
      expect(root.querySelector(".fg-pick-strip")!.textContent).toContain("Open finish page");
    });
    it("lists only what is known, and a chip count equals the rows", () => {
      const root = parse(
        renderToStaticMarkup(
          <GuideComparison
            focus={focus}
            shelf={[like]}
            target={{ kind: "all" }}
            pick={null}
            exact={false}
            focusName="Guide Test Bourbon"
          />,
        ),
      );
      const row = root.querySelector(".fg-cmp-row")!;
      expect(row.textContent).not.toMatch(/Age|Finish/);
      expect(row.textContent).toContain("Distillery");
      expect(root.querySelectorAll(".fg-cmp-row")).toHaveLength(1);
      const chip = composition().querySelector(".fg-all-chip")!;
      expect(chip.textContent).toContain("· 1");
    });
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
