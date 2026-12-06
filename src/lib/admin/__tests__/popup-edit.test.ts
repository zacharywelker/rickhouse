import { describe, expect, it } from "vitest";
import { editFormData } from "../popup-edit";

const entries = (form: FormData) => Object.fromEntries(form.entries());

describe("editFormData", () => {
  it("carries a value the popup does not show", () => {
    const form = entries(editFormData({ name: "A", notes: "n", founded: 1870 }, { name: "A" }));
    expect(form).toMatchObject({ notes: "n", founded: "1870" });
  });

  it("lets a shown value override the loaded one", () => {
    expect(entries(editFormData({ name: "A", notes: "n" }, { name: "A", notes: "x" })).notes).toBe("x");
  });

  it("sends a cleared field as an empty string, so it clears", () => {
    expect(entries(editFormData({ name: "A", notes: "n" }, { notes: "" })).notes).toBe("");
  });

  it("removes a key the popup turned off or emptied", () => {
    const form = entries(editFormData({ name: "A", isDefunct: true, companyId: 3 }, { isDefunct: false, companyId: null }));
    expect(form).not.toHaveProperty("isDefunct");
    expect(form).not.toHaveProperty("companyId");
  });

  it("writes true as on, and carries a loaded true the same way", () => {
    expect(entries(editFormData({ name: "A" }, { isSecret: true })).isSecret).toBe("on");
    expect(entries(editFormData({ name: "A", isPartial: true }, {})).isPartial).toBe("on");
  });

  it("omits loaded false, null and undefined", () => {
    const form = entries(editFormData({ a: false, b: null }, {}));
    expect(form).toEqual({});
  });

  it("drops what omit names", () => {
    expect(entries(editFormData({ name: "A", disclosure: "undisclosed" }, {}, ["disclosure"]))).not.toHaveProperty("disclosure");
  });

  it("keeps the slug while the name is unchanged", () => {
    expect(entries(editFormData({ name: "A", slug: "custom" }, { name: "A" })).slug).toBe("custom");
  });

  it("drops the slug when the name changes, so it regenerates", () => {
    expect(entries(editFormData({ name: "A", slug: "custom" }, { name: "B" }))).not.toHaveProperty("slug");
  });

  it("adds no slug the row did not have", () => {
    expect(entries(editFormData({ name: "A" }, { name: "B" }))).not.toHaveProperty("slug");
  });
});
