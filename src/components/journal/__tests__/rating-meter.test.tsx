import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it } from "vitest";
import { RatingMeter } from "../rating-meter";
import { RatingBar } from "../rating-bar";

function render(value: number | null) {
  return parse(renderToStaticMarkup(<RatingMeter value={value} onChange={() => {}} idPrefix="pour" />));
}

describe("RatingMeter static markup", () => {
  it("exposes the rating and fills fifteen of twenty half-step segments", () => {
    const root = render(7.5);
    const slider = root.querySelector('[role="slider"]')!;
    expect(slider.getAttribute("tabindex")).toBe("0");
    expect(slider.getAttribute("aria-label")).toBe("Rating");
    expect(slider.getAttribute("aria-valuemin")).toBe("0");
    expect(slider.getAttribute("aria-valuemax")).toBe("10");
    expect(slider.getAttribute("aria-valuenow")).toBe("7.5");
    expect(slider.getAttribute("aria-valuetext")).toBe("7.5 out of 10");
    expect(root.querySelectorAll("[data-rating-segment]")).toHaveLength(20);
    expect(root.querySelectorAll('[data-filled="true"]')).toHaveLength(15);
    for (const segment of root.querySelectorAll('[data-filled="true"]')) {
      expect(segment.getAttribute("style")).toContain("background-color:rgb(194,204,68)");
    }
    expect(root.querySelector('[data-rating-handle]')!.getAttribute("style")).toContain("left:75%");
  });

  it.each([null, Number.NaN])("renders %s as unrated without a numeric ARIA value or colored fill", (value) => {
    const root = render(value);
    const slider = root.querySelector('[role="slider"]')!;
    expect(slider.getAttribute("aria-valuetext")).toBe("Not rated");
    expect(slider.hasAttribute("aria-valuenow")).toBe(false);
    expect(root.querySelectorAll('[data-filled="true"]')).toHaveLength(0);
    expect(root.toString()).not.toMatch(/rgb\(/);
  });

  it("keeps feedback in an sr-only live region and shows only the editable number", () => {
    const root = render(7.5);
    const status = root.querySelector('[role="status"]')!;
    expect(status.classList.contains("sr-only")).toBe(true);
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.id).toBe("pour-msg");
    status.remove();
    expect(root.textContent.trim()).toBe("7.5");
    expect(root.querySelector("button")!.getAttribute("aria-label")).toBe("Rating. Click to type a value");
  });
});

describe("existing RatingBar null contract", () => {
  it("renders nothing in a row", () => {
    expect(renderToStaticMarkup(<RatingBar value={null} size="row" />)).toBe("");
  });

  it("says Not rated in a pane", () => {
    expect(parse(renderToStaticMarkup(<RatingBar value={null} size="pane" />)).textContent).toBe("Not rated");
  });
});
