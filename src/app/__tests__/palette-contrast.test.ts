import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../globals.css", import.meta.url), "utf8");
const increasedContrast = css.match(
  /@media\s*\(prefers-contrast:\s*more\)\s*\{\s*:root\s*\{([^}]*)\}/,
)?.[1] ?? "";

const schemes = ["light", "dark"] as const;
type Scheme = (typeof schemes)[number];

function color(token: string, scheme: Scheme, overrides = "") {
  const pair = /^\s*--TOKEN:\s*light-dark\(\s*(#[\da-f]{6})\s*,\s*(#[\da-f]{6})\s*\)\s*;/im;
  const declaration = new RegExp(pair.source.replace("TOKEN", token), pair.flags);
  const hex = (overrides || css).match(declaration)?.[scheme === "light" ? 1 : 2];
  if (!hex) throw new Error(`Missing --${token} color pair`);
  return hex;
}

function luminance(hex: string) {
  function linearChannel(offset: number) {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }

  return linearChannel(1) * 0.2126 + linearChannel(3) * 0.7152 + linearChannel(5) * 0.0722;
}

function contrast(foreground: string, background: string, scheme: Scheme, overrides?: string) {
  const first = luminance(color(foreground, scheme, overrides));
  const second = luminance(color(background, scheme));
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function expectContrast(foreground: string, background: string, scheme: Scheme, minimum: number, overrides?: string) {
  expect.soft(
    contrast(foreground, background, scheme, overrides),
    `${scheme}: --${foreground} on --${background}`,
  ).toBeGreaterThanOrEqual(minimum);
}

const surfaces = ["background", "card", "header"];

describe.each(schemes)("%s web palette", (scheme) => {
  it("keeps text and focus indicators readable on the main surfaces", () => {
    for (const surface of surfaces) {
      expectContrast("foreground", surface, scheme, 4.5);
      expectContrast("muted-foreground", surface, scheme, 4.5);
      expectContrast("ring", surface, scheme, 3);
    }
    expectContrast("card-foreground", "card", scheme, 4.5);
  });

  it("keeps the field edge and destructive button distinct on a card", () => {
    expectContrast("input", "card", scheme, 3);
    expectContrast("destructive-fill", "card", scheme, 3);
    expectContrast("destructive-fill-foreground", "destructive-fill", scheme, 4.5);
  });

  it("strengthens muted text and edges with Increase Contrast", () => {
    expect(increasedContrast).not.toBe("");
    for (const surface of surfaces) {
      expectContrast("muted-foreground", surface, scheme, 7, increasedContrast);
    }
    expectContrast("border", "card", scheme, 3, increasedContrast);
    expectContrast("input", "card", scheme, 3, increasedContrast);
    for (const token of ["muted-foreground", "border", "input"]) {
      expect.soft(contrast(token, "card", scheme, increasedContrast), `${scheme}: --${token}`)
        .toBeGreaterThan(contrast(token, "card", scheme));
    }
  });
});

it("keeps dark status text readable on the main surfaces", () => {
  for (const status of ["destructive", "info", "success", "warning"]) {
    for (const surface of surfaces) {
      expectContrast(status, surface, "dark", 4.5);
    }
  }
});

it("keeps dark chart series and category swatches distinct from their surfaces", () => {
  const declarations = css.match(/^ *--(?:category-[\w-]+|viz-series-\d+):/gm);
  if (!declarations) throw new Error("Missing chart and category colors");
  for (const declaration of declarations) {
    const token = declaration.trim().slice(2, -1);
    expectContrast(token, "background", "dark", 3);
    expectContrast(token, "card", "dark", 3);
  }
});
