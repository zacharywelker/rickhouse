import { describe, expect, it } from "vitest";
import { movedTo } from "../edit-redirect";

const row = (slug: string) => ({ id: 3, values: { slug } });

describe("movedTo", () => {
  it("moves to an edited slug", () => {
    expect(movedTo("stores", row("old-slug"), row("new-slug"))).toBe("/stores/new-slug");
  });

  it("stays on an unchanged slug", () => {
    expect(movedTo("stores", row("same"), row("same"))).toBeNull();
  });

  it("stays when the previous slug is blank", () => {
    expect(movedTo("stores", row(" "), row("new-slug"))).toBeNull();
  });

  it("stays when the saved slug is blank", () => {
    expect(movedTo("stores", row("old-slug"), row(" "))).toBeNull();
  });

  it.each(["mashbills", "ingredients"])("stays on the %s id route", (resource) => {
    expect(movedTo(resource, row("old-slug"), row("new-slug"))).toBeNull();
  });

  it.each(["categories", "tags"])("stays for %s without an entity page", (resource) => {
    expect(movedTo(resource, row("old-slug"), row("new-slug"))).toBeNull();
  });
});
