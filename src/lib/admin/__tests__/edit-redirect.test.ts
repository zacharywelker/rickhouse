import { describe, expect, it } from "vitest";
import { pathAfterEdit } from "../edit-redirect";

describe("pathAfterEdit", () => {
  it("moves to an edited slug", () => {
    expect(pathAfterEdit("stores", { id: 3, values: { slug: "new-slug" } }, "/stores/old-slug")).toBe("/stores/new-slug");
  });

  it("stays on an unchanged slug", () => {
    expect(pathAfterEdit("stores", { id: 3, values: { slug: "same" } }, "/stores/same")).toBeNull();
  });

  it("stays when the slug is blank", () => {
    expect(pathAfterEdit("stores", { id: 3, values: { slug: " " } }, "/stores/old-slug")).toBeNull();
  });

  it("stays on an id route", () => {
    expect(pathAfterEdit("mashbills", { id: 7, values: {} }, "/mashbills/7")).toBeNull();
  });

  it("stays for resources without an entity page", () => {
    expect(pathAfterEdit("categories", { id: 3, values: { slug: "category" } }, "/admin/categories")).toBeNull();
  });
});
