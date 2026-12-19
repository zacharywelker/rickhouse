import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, typeForFileName } from "@/lib/image-types";
import { checkFile, failureMessage, linkFailure, type PhotoFailure } from "../photo-errors";

const file = (name: string, type: string, size = 1000) => ({ name, type, size });

describe("checkFile", () => {
  it("accepts HEIC and the other stored types", () => {
    expect(checkFile(file("a.heic", "image/heic"))).toBeNull();
    expect(checkFile(file("a.heif", "image/heif"))).toBeNull();
    expect(checkFile(file("a.jpg", "image/jpeg"))).toBeNull();
  });
  it("refuses what is not an image", () => {
    expect(checkFile(file("a.txt", "text/plain"))).toBe("not-an-image");
    expect(checkFile(file("a.svg", "image/svg+xml"))).toBe("not-an-image");
    expect(checkFile(file("a", ""))).toBe("not-an-image");
  });
  it("takes an empty type from the extension, as some browsers report HEIC", () => {
    expect(checkFile(file("IMG_1.HEIC", ""))).toBeNull();
    expect(checkFile(file("a.jpeg", ""))).toBeNull();
    expect(checkFile(file("a.pdf", ""))).toBe("not-an-image");
  });
  it("accepts exactly the limit and refuses one byte more", () => {
    expect(checkFile(file("a.png", "image/png", MAX_UPLOAD_BYTES))).toBeNull();
    expect(checkFile(file("a.png", "image/png", MAX_UPLOAD_BYTES + 1))).toBe("too-big");
  });
});

describe("failureMessage", () => {
  const all: PhotoFailure[] = ["not-an-image", "too-big", "did-not-finish", "link-unreachable", "link-not-a-photo"];
  it("is a short plain sentence in Sentence case for each failure", () => {
    for (const failure of all) {
      const text = failureMessage(failure);
      expect(text.length).toBeLessThan(50);
      expect(text).toMatch(/^[A-Z][a-z]/);
      expect(text).not.toMatch(/[a-z] [A-Z][a-z]/); // no Title Case words after the first
      expect(text.endsWith(".")).toBe(true);
    }
    expect(failureMessage("too-big")).toBe("That photo is over the 10 MB limit.");
  });
});

describe("linkFailure", () => {
  it("tells a page or a non-image from an unreachable link", () => {
    expect(linkFailure("The link is a web page, not a photo.")).toBe("link-not-a-photo");
    expect(linkFailure("The file is not an image.")).toBe("link-not-a-photo");
    expect(linkFailure("Could not download the link.")).toBe("link-unreachable");
    expect(linkFailure("That does not look like a link.")).toBe("link-unreachable");
  });
});

describe("typeForFileName", () => {
  it("names the type an extension stands for, so a file with no type can be sent with one", () => {
    expect(typeForFileName("IMG_1.HEIC")).toBe("image/heic");
    expect(typeForFileName("a.heif")).toBe("image/heif");
    expect(typeForFileName("a.jpeg")).toBe("image/jpeg");
    expect(typeForFileName("a.pdf")).toBeNull();
    expect(typeForFileName("heic")).toBeNull();
  });
});
