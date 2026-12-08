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
      expect(segment.getAttribute("style")).toContain("background-color:color-mix(in srgb, var(--rating-7), var(--rating-8) 50%)");
    }
    expect(root.querySelector('[data-rating-handle]')!.getAttribute("style")).toContain("left:75%");
  });

  it.each([null, Number.NaN])("renders %s as unrated without a numeric ARIA value or colored fill", (value) => {
    const root = render(value);
    const slider = root.querySelector('[role="slider"]')!;
    expect(slider.getAttribute("aria-valuetext")).toBe("Not rated");
    expect(slider.hasAttribute("aria-valuenow")).toBe(false);
    expect(root.querySelectorAll('[data-filled="true"]')).toHaveLength(0);
    for (const segment of root.querySelectorAll("[data-rating-segment]")) {
      expect(segment.getAttribute("style")).not.toContain("background-color");
    }
  });

  it("keeps feedback in an sr-only live region and shows only the editable number", () => {
    const root = render(7.5);
    const status = root.querySelector('[role="status"]')!;
    expect(status.classList.contains("sr-only")).toBe(true);
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.id).toBe("pour-msg");
    status.remove();
    expect(root.querySelector("[data-rating-value]")!.textContent).toBe("7.5");
    expect(root.textContent.trim()).toBe("7.5 / 10");
    expect(root.querySelector('button [aria-hidden="true"]')!.textContent).toBe(" / 10");
    expect(root.querySelector("button")!.getAttribute("aria-label")).toBe("Rating 7.5 out of 10. Click to type a value");
  });

  it("names the number button with its value, or says the rating is not set", () => {
    expect(render(10).querySelector("button")!.getAttribute("aria-label")).toBe("Rating 10 out of 10. Click to type a value");
    expect(render(null).querySelector("button")!.getAttribute("aria-label")).toBe("Rating not set. Click to type a value");
  });

  it("leaves the handle uncolored (ink from the stylesheet) while the segments carry the rating color", () => {
    const style = render(7.5).querySelector("[data-rating-handle]")!.getAttribute("style")!;
    expect(style).not.toMatch(/background|rgb\(/);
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
