# Dark mode: design

Status: palette and rules decided with the owner on 2026-12-07. The web palette, field edges and Increase Contrast are implemented. The photo and Journal treatments and iOS work are pending. Contrast figures are calculated from the hex values (WCAG relative luminance), not measured on a screen.
Fills in `DESIGN.md` section 3.1 (where dark was "undecided") and the "Dark mode is out of scope" line of `2026-10-08-web-redesign-design.md`. Interactive comparison the owner used: the "Dark Palettes" mockup (private artifact, 2026-12-07).

## 1. The palette ("B", a deeper navy)

The dark ground is a deeper navy than the logo's `#14213D`. Surfaces step up from it with the same recipe as light mode: ivory mixed into the ground at a fixed percentage.

| Role | Light (shipped) | Dark | How the dark value is made |
|---|---|---|---|
| Ground (`--background`) | `#FFF8E7` | `#0E1629` | chosen |
| Card (`--card`) | `#FFFCF2` | `#1C2434` | ivory 6% over ground |
| Muted (`--muted`, hover, locked) | `#F3EDDE` | `#242A3A` | ivory 9% |
| Header row (`--header`) | `#E8E3D6` | `#2B3140` | ivory 12% |
| Hairlines (`--border`) | `#CBC9C2` | `#434853` | ivory 22% |
| Field and control edges (`--input`) | `#CBC9C2` today, `#8A8E98` new | `#434853` today, `#6E7075` new | section 7 |
| Text (`--foreground`) | `#14213D` | `#FFF8E7` | full ivory, the app's white. A dimmed ivory (88%) was tried and dropped on 2026-12-07 so every text and fill is one color. |
| Muted text (`--muted-foreground`) | `#4C5566` | `#C5C2B9` | ivory 76% |
| Filled controls | ink `#14213D` | navy `#35425C` | ivory labels in both modes, with the control edge in dark mode |
| Focus ring | `#005fcc` | `#4d9fff` (kept) | 6.6, 5.7, 4.8 on ground, card, header |
| Danger / info / success / warning (as text) | see globals | `#F77064` / `#47A1E1` / `#2FB15D` / `#DC8809` | saturation kept, lightness raised only as far as 4.5:1 needs |
| Destructive fill (the confirm button) | `#b42318`, white label | `#CA3A2F`, ivory label | label 4.8:1; the fill is 3.1:1 against the card and 3.6:1 against the ground |

Contrast of the dark values:

| Pair | Ground | Card | Header row |
|---|---|---|---|
| Text, full ivory (`#FFF8E7`) | 17.0 | 14.7 | 12.3 |
| Muted text | 10.1 | 8.7 | 7.3 |
| Status colors (lowest of the four) | 6.4 | 5.5 | 4.6 |

Light mode text is 15.1:1 on the page for comparison. The destructive fill's label is white in light and ivory in dark; the `destructive` Button variant is `bg-destructive text-white` today (12 uses, the confirm buttons in the delete dialogs and the Bulk editor delete bar), so using the status text color as a fill would leave a light coral with a light label (2.8:1).

## 2. Why this one

- **A (logo navy `#14213D` as the ground):** about three times the luminance of a typical dark UI ground (0.016 against 0.0055 for GitHub's, from memory), so it reads as "navy themed" more than dark. Status text on its header row is 4.0:1, under Apple's 4.5:1 floor.
- **C (warm charcoal `#181713`, what the code has today):** sits oddly beside a navy-ink light mode.
- **D (deep ground with logo-navy cards) and E (darkest navy, `#070B14`):** shown to the owner and not chosen. E's navy tint risks reading as plain black at low screen brightness.
- **B:** genuinely dark (luminance 0.008), still visibly navy, text and status colors clear 4.5:1 on every surface, and `DESIGN.md` already says the logo's navy ground is not the dark palette, so no rule is overridden.

## 3. Increase Contrast

Apple tells apps to test dark mode with Increase Contrast, and warns that it can reduce text contrast. The system setting maps to `prefers-contrast: more` on the web and to a High Contrast variant of a Color Set on iOS. Both modes get it.

| | Dark default | Dark, Increase Contrast | Light default | Light, Increase Contrast |
|---|---|---|---|---|
| Text | `#FFF8E7` | `#FFF8E7` | `#14213D` | `#14213D` |
| Muted text | `#C5C2B9` | `#ECE6D8` (12.5 on card) | `#4C5566` | `#222E47` (13.2 on card) |
| Hairlines (`--border`) | `#434853` (1.7 on card) | `#7A7C7E` (3.7 on card) | `#CBC9C2` (1.6 on card) | `#7E848E` (3.7 on card) |
| Field and control edges (`--input`) | `#6E7075` (3.1 on card) | `#7A7C7E` (3.7 on card) | `#8A8E98` (3.2 on card) | `#7E848E` (3.7 on card) |

Dark text is already full ivory, so Increase Contrast changes the muted text and the borders only. In the default themes the field and control edges already reach 3:1 (section 7); Increase Contrast makes them, and the hairlines, a little stronger.

## 4. Photos on a white mat

A bottle photo shown on a white or paper mat glows against a dark ground (white against `#0E1629` is 18.0:1). Apple's guidance is to darken such images slightly. Owner's numbers:

- **4%** darker (`brightness(0.96)`), in dark mode, in every contrast setting. (The owner had picked 8% to pair with dimmed text; it went when the dimmed text did.)

Only photos on a white or paper mat. Cutouts and photos in a category-colored frame are left alone. Applies in dark mode only. These are the owner's judgment from a mockup with stand-in photos; check them on real photos on a real display.

Web places to check (found by search, not audited): `src/components/photos/photo-slot.tsx`, `src/components/bottles/bottle-gallery.tsx`, `src/components/expressions/expression-form.tsx`, `src/components/bulk-editor/rail-panel.tsx`.

## 5. Apple's guidelines (`developer.apple.com/design/human-interface-guidelines/dark-mode`, read 2026-12-07)

| Guideline | What it means here |
|---|---|
| Avoid an app-specific appearance setting | iOS follows the system, and has no in-app Appearance setting today (none found in `ios/`); do not add one. (`DESIGN.md` lists "Appearance: System / Light / Dark" in the *web* account menu, not iOS; that stays.) The web has no system settings page, so its existing toggle (`src/components/theme-toggle.tsx`, defaulting to System) is a separate case and stays. |
| Look good in both modes, and when Auto switches while running | Real dynamic colors, not a one-time read of the setting. `RickhouseApp.swift` currently forces `.preferredColorScheme(.light)`. |
| Test with Increase Contrast and Reduce Transparency | Section 3. |
| Use adaptive colors and Color Sets, not hard-coded values | `Theme.swift` colors move to asset-catalog Color Sets with light, dark and high-contrast variants. |
| Contrast no lower than 4.5:1, strive for 7:1 for small text | Section 1. Muted text is 7.3:1 or better on every surface at the 76% mix. |
| Soften white backgrounds in images | Section 4. |
| iOS and iPadOS use base and elevated backgrounds | Page and card map to base and elevated. Sheets and popovers (the + sheet, the data-sheet popups) use the card color. |

## 6. Plan

**Phase 1, web.** Three PRs, in this order: (1) field and control edges (step 3), which also fixes light mode today; (2) the tokens, status colors, destructive fill, Increase Contrast and the contrast test (steps 1, 2, 6 and 8); (3) photo softening and the Journal changes (step 4 and section 8). Steps:
1. `globals.css`: replace the dark half of each `light-dark()` pair with the values above, replace the `--header` dark value (it exists, with the old brown `#302d26`), and add a `@media (prefers-contrast: more)` block for section 3.
2. Replace the old dark status colors (`--destructive`, `--success`, `--warning`, `--info`) with the vivid set, and re-derive the dark chart tokens (`--viz-grid`, `--viz-accent`, `--viz-accent-soft`) from the new ground. `--viz-series-*` and the category colors are not changed, but need a contrast check on the new ground (the category swatches already clear 3:1 against it). Then the Journal's three dark-mode changes in section 8 (the raised panel, the offset shadow and the rating scale's low stops). Add a `--destructive-fill` token, `light-dark(#b42318, #CA3A2F)`, with a white (light) or ivory (dark) label, and use it for the filled `destructive` Button variant instead of reusing the status text color.
3. Field and control edges (section 7): the stronger `--input`, and point the outline button and the chips and toggles at it.
4. Photo softening (section 4) as one class applied to photos on a mat.
5. The theme script and toggle stay as they are. `color-scheme` and the `data-theme` stamp already drive the pairs.
6. `DESIGN.md` section 3.1: write the dark palette, the Increase Contrast table and the iOS note. The "Appearance: System / Light / Dark" line is in the web account menu and stays as it is.
7. Verify in a browser, both themes, desktop and phone, with and without Increase Contrast. Pages: Collection, Bulk editor (header row, locked cells, an editable cell), Numbers (charts), a bottle page with a white-mat photo, a popup, the Journal (the rating meter and the raised panel), and a form with a focused and an invalid field. Also open a delete dialog and check its confirm button.
8. A unit test (vitest, which CI runs with `npm test`) that reads the `light-dark()` pairs from `globals.css` and asserts the ratios in sections 1 and 3: text, muted text and status colors 4.5:1 or better on the ground, card and header row, the destructive label 4.5:1 on its fill, and field edges 3:1 on the card. CI does not run Playwright, so this is the check that is enforced on every PR.

**Phase 2, iOS** (separate PR, needs the Mac build host):
1. Remove `.preferredColorScheme(.light)`. Move `Theme.swift` colors to Color Sets with light, dark and High Contrast variants.
2. Base and elevated backgrounds for sheets and popovers.
3. A shared fixture of hex values per role, checked by a test on each platform, so the two apps cannot drift.
4. Check in the Simulator: light, dark, Increase Contrast, Reduce Transparency, and Auto switching while the app runs.
5. Optional: a dark app icon variant (not from the Apple page; from general knowledge of iOS icons).

## 7. Field and control edges

Decided with the owner on 2026-12-07, from the "Field Borders" mockup. The edge of every bordered control is raised to 3:1 against the card, which is what WCAG 1.4.11 (non-text contrast, AA) asks for a control's boundary. Row lines and hairlines stay as they are.

| | Light | Dark B |
|---|---|---|
| `--input` today | `#CBC9C2` (1.6:1 on card) | `#434853` (1.7:1) |
| `--input` new | `#8A8E98` (3.19:1 on card, 3.10 on page) | `#6E7075` (3.14:1 on card, 3.64 on page) |
| Increase Contrast | `#7E848E` (3.7:1) | `#7A7C7E` (3.7:1) |

Which controls, from a search of `src` on 2026-12-07 (to verify in the build):
- Inputs and textareas already use `border-input`. Selects and the Bulk editor cells use it too, as far as the search showed.
- The outline `Button` variant uses `border-border` today. Change it to `border-input`. This was the owner's call, for consistency: a button beside a field gets the same edge.
- Chips and toggles (`src/components/sheet/chip-styles`): check which border they use and move them to `--input`.
- The checkbox edge already uses the muted text color and needs no change.
- Row lines, dividers, table and card hairlines stay on `--border`. `border-input` has 22 uses in `src` and `border-border` 235, so the change is the token plus the button and chip classes, not a global border change.
- The focus ring and the red error border are unchanged.

## 8. The Journal in dark

The Journal (#489) is built mostly from `--foreground` and `--background` (`border-foreground` 32 times, `bg-foreground/10` for the selected row, and so on), so its panels, pill search, chips, selects and buttons turn ivory-on-navy with no change. Three things do not adapt. Decided with the owner on 2026-12-07 from the "Journal in Dark" mockup:

1. **Raised panel.** `--panel-raised` has the old warm-brown dark value `#211f1a` (1.09:1 against the new ground). It becomes the dark card color `#1C2434`. There is no separate raised color. It is used in only two places, the track behind the rating meter and the box for typing a rating (`globals.css`); the big Journal panels use `bg-background`. So the change is hard to see on screen. It is a one-line token change that keeps the old brown off the navy.
2. **Offset shadow.** The Journal's hard offset shadows use `color-mix(in srgb, var(--foreground) 18%, transparent)` in 8 places, which is a faint light edge in dark. Add a `--shadow-offset` token: unchanged in light, `rgba(0, 0, 0, 0.55)` in dark, and use it in those places.
3. **Rating scale, low stops (`DESIGN.md` section 3.4).** Against the dark card, stops 0 to 2 are 1.3, 1.8 and 2.5:1, under the 3:1 a meaningful graphic needs. In dark only, lighten them:

| Stop | Light and dark today | Dark, new | On dark card | On dark ground |
|---|---|---|---|---|
| 0 | `#6E1218` | `#DA2430` | 3.16 | 3.66 |
| 1 | `#922121` | `#D33B3B` | 3.30 | 3.83 |
| 2 | `#B5302A` | `#D2453F` | 3.46 | 4.01 |

Stops 3 to 10 stay as they are (stop 3, `#CB4B2A`, is 3.39:1 on the card). Light mode is unchanged. The cost, accepted by the owner: stops 0 to 3 become near-identical reds in dark, so the low end loses its steps; the number is always printed beside the color and the meter keeps its outline. `DESIGN.md` section 3.4 says there is one scale for everyone (meaning no color-blind setting); add that the three lowest stops have a lighter dark variant. The outline option (an ivory outline on filled bars, segments and dots, scale unchanged) was shown and not chosen.

Implementation: the stops are a table in `src/lib/journal/rating.ts` (its test pins stop 0 as `rgb(110,18,24)`), and the meter, the rating bar and the trend dots set the color inline from it. The `--rating-0` to `--rating-10` custom properties in `globals.css` exist, but as far as a search showed nothing reads them, so adding `light-dark()` pairs there would change nothing. The build needs a way to pick the dark values by theme: the simplest is to make those three components read `var(--rating-N)` (interpolating between stops with `color-mix`) and give `--rating-0` to `--rating-2` `light-dark()` pairs, then update the test. Check the result in the browser, since the meter animates between colors. On iOS, the same three values as Color Set variants if the Journal's rating color exists there.

## 9. Open items

- **Journal controls and rules.** Dark mode uses quieter fills for primary actions, a visible underline on selected segments, and the structural hairline color for panel frames and section rules. Several Journal chip borders still use full-strength ink.
- **Hairlines** (row lines, dividers, card edges) stay at about 1.6:1 (light) and 1.7:1 (dark) by design, since they identify no control. Bordered controls are covered in section 7.
- **Muted text on the header row** is 7.3:1 at the 76% mix, so it clears 7:1; no action, noted so it is not lowered later.
- **Status colors in light mode** were not revisited here.
- **Real photos:** the 4% value needs a check on real photos.
- **iOS dark app icon** is undecided.
