import { describe, expect, it } from "vitest";
import { entityHref } from "../entity-href";
import type { CellValue } from "../types";

describe("entityHref", () => {
  it.each([
    ["distilleries", "mgp", "/distilleries/mgp"],
    ["companies", "sazerac", "/companies/sazerac"],
    ["brands", "buffalo-trace", "/brands/buffalo-trace"],
    ["finishes", "port", "/finishes/port"],
    ["stores", "local-shop", "/stores/local-shop"],
    ["cooperages", "independent-stave", "/cooperages/independent-stave"],
  ])("links %s by slug", (resource, slug, expected) => {
    expect(entityHref(resource, { id: 4, values: { slug } })).toBe(expected);
  });

  it.each([
    ["mashbills", 7, "/mashbills/7"],
    ["ingredients", 9, "/ingredients/9"],
  ] as const)("links %s by id without a slug", (resource, id, expected) => {
    expect(entityHref(resource, { id, values: {} })).toBe(expected);
  });

  it.each(["categories", "tags", "unknown", "toString"])("has no entity link for %s", (resource) => {
    expect(entityHref(resource, { id: 4, values: { slug: "example" } })).toBeNull();
  });

  it.each(["companies", "brands", "distilleries", "finishes", "stores", "cooperages"])(
    "has no link for %s with a missing, blank or non-string slug",
    (resource) => {
      expect(entityHref(resource, { id: 4, values: {} })).toBeNull();
      for (const slug of ["", " \t\n ", 0, 42, false, true, null] satisfies CellValue[]) {
        expect(entityHref(resource, { id: 4, values: { slug } })).toBeNull();
      }
    },
  );
});
