import { describe, expect, it } from "vitest";
import { classifyText, imageFiles, isTypingTarget, newPhotoId } from "../photo-slot-input";

describe("classifyText (what a paste or a drop of plain text is)", () => {
  it("takes an http or https address as a link, trimmed", () => {
    expect(classifyText("https://example.com/a.png")).toEqual({ kind: "link", url: "https://example.com/a.png" });
    expect(classifyText("  http://example.com/x?y=1#z \n")).toEqual({ kind: "link", url: "http://example.com/x?y=1#z" });
  });

  it("takes the first line of a copied list of addresses", () => {
    expect(classifyText("https://example.com/a.png\nhttps://example.com/b.png")).toEqual({ kind: "link", url: "https://example.com/a.png" });
  });

  it("says text that is not an http(s) link is text, so the page can say it is not a link", () => {
    for (const text of ["Pursuit Spirits", "ftp://example.com/a.png", "javascript:alert(1)", "data:image/png;base64,AAAA", "example.com/a.png", "two words https://example.com"]) {
      expect(classifyText(text), text).toEqual({ kind: "text" });
    }
  });

  it("says nothing for an empty clipboard", () => {
    expect(classifyText("")).toEqual({ kind: "empty" });
    expect(classifyText("  \n ")).toEqual({ kind: "empty" });
  });
});

describe("isTypingTarget (⌘V is ignored while a field has the cursor)", () => {
  it("is true for text-like fields, a textarea, a select and anything editable", () => {
    for (const type of ["text", "search", "url", "email", "tel", "password", "number", "date"]) {
      expect(isTypingTarget({ tagName: "INPUT", type }), type).toBe(true);
    }
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("is false for the body, a button, a link and the controls that take no typing", () => {
    for (const target of [null, { tagName: "BODY" }, { tagName: "BUTTON" }, { tagName: "A" }, { tagName: "DIV" }, { tagName: "INPUT", type: "checkbox" }, { tagName: "INPUT", type: "radio" }, { tagName: "INPUT", type: "button" }, { tagName: "INPUT", type: "file" }, { tagName: "INPUT", type: "range" }]) {
      expect(isTypingTarget(target), JSON.stringify(target)).toBe(false);
    }
  });
});

describe("imageFiles", () => {
  it("keeps images, in order, and drops everything else", () => {
    const a = new File(["x"], "a.png", { type: "image/png" });
    const b = new File(["x"], "b.txt", { type: "text/plain" });
    const c = new File(["x"], "c.jpg", { type: "image/jpeg" });
    expect(imageFiles([a, b, c])).toEqual([a, c]);
    expect(imageFiles([])).toEqual([]);
  });
});

describe("newPhotoId", () => {
  it("is unique, and works without crypto.randomUUID (plain http)", () => {
    const ids = new Set(Array.from({ length: 200 }, () => newPhotoId()));
    expect(ids.size).toBe(200);
  });
});
