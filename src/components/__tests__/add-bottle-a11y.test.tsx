import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SheetRow } from "@/components/sheet/sheet-row";
import { Checkbox } from "@/components/ui/checkbox";

// The picker, error and focus behaviour needs a browser: e2e/add-bottle-a11y.spec.ts.

describe("a sheet row", () => {
  it("is a group named by its caption", () => {
    const html = renderToStaticMarkup(<SheetRow label="Bought"><button type="button">x</button></SheetRow>);
    const labelId = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain('role="group"');
    expect(labelId).toBeTruthy();
    expect(html).toContain(`id="${labelId}"`);
  });
});

describe("the checkbox", () => {
  it("draws its edge in a colour that is 3:1 against the page, not the faint input border (which was 1.7:1)", () => {
    const html = renderToStaticMarkup(<Checkbox />);
    expect(html).toContain("border-muted-foreground");
    expect(html).not.toContain("border-input");
  });
});
