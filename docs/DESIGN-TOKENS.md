# Rickhouse — Design Tokens

[Design brief](DESIGN-BRIEF.MD) · [Design system](../DESIGN.md)

Use the shipped columns to check what appears in the app today. The approved column records the next palette. [Web CSS](../src/app/globals.css) · [iOS theme](../ios/Rickhouse/Theme.swift) · [Dark-mode decision](superpowers/specs/2026-12-07-dark-mode-design.md)

## 1. Core philosophy

Start with ivory, ink and a real bottle photo. Reach for an existing token before adding a color. When color tells you something, put a name, value, or icon beside it.

## 2. CSS architecture

On web, define theme-dependent roles as `light-dark()` pairs in `:root` and map them to Tailwind utilities through `@theme inline`. Components use roles such as `bg-card`, `text-muted-foreground`, `border-border`, `border-input` and `ring-ring`. On web, the system controls `color-scheme` unless the user selects Light or Dark. The override is the `data-theme` attribute on the root element.

## 3. Color system

### 3.2 Neutral palette

| Role | Token | Shipped light | Shipped dark | Approved update |
| --- | --- | --- | --- | --- |
| Page | `--background` | `#FFF8E7` | `#181713` | Dark `#0E1629` |
| Primary text and card text | `--foreground`, `--card-foreground` | `#14213D` | `#F4F1E8` | Dark `#FFF8E7` |
| Card and elevated surface | `--card` | `#FFFCF2` | `#211F1A` | Dark `#1C2434` |
| Hover and locked surface | `--muted` | `#F3EDDE` | `#292720` | Dark `#242A3A` |
| Secondary text | `--muted-foreground` | `#4C5566` | `#D1CDC2` | Dark `#C5C2B9` |
| Sheet column header | `--header` | `#E8E3D6` | `#302D26` | Dark `#2B3140` |
| Structural hairline | `--border` | `#CBC9C2` | `#514D43` | Dark `#434853` |
| Control edge | `--input` | `#CBC9C2` | `#514D43` | Light `#8A8E98`, dark `#6E7075` |
| Primary action | `--primary` | `#14213D` | `#F4F1E8` | Dark `#FFF8E7` |
| Primary action text | `--primary-foreground` | `#FFF8E7` | `#181713` | Dark `#0E1629` |
| Journal rating track and input | `--panel-raised` | `#FFF8E7` | `#211F1A` | Dark `#1C2434` |

The web light ground, card, muted colors, structural rules and sheet header shipped in [PR #486](https://github.com/zacharywelker/rickhouse/pull/486) and [PR #488](https://github.com/zacharywelker/rickhouse/pull/488). iOS currently uses paper `#FFF8E7`, ink `#14213D`, muted text `#5B6478` and error text `#BA0C2F`.

### 4. Semantic surfaces

Use the page color for the page, including Journal panels. A card marks a raised layer. The Bulk editor uses the muted color for hover and locked cells, and the header color for column headings. In Journal, the raised token is for the rating track and numeric input.

### 5. Text colors

Use foreground for content, muted foreground for metadata, and primary foreground on primary actions. Use a dedicated light or dark foreground when the label sits on a fixed category fill. Keep semantic text colors legible on the page, card and header.

### 6. Borders and rules

Use `--border` for row dividers, table structure and card edges. Use `--input` for bordered controls. The approved control-edge update covers fields, outline buttons, sheet chips and toggles. The Journal's full-strength ink edges are a separate open decision. [Field and control edges](superpowers/specs/2026-12-07-dark-mode-design.md#7-field-and-control-edges)

## 7. Category colors

The [16-color spirit-kind palette](../DESIGN.md#32-category-palette) is the intended category system and is implemented by the iOS `CategoryPalette` name matcher. The current web category helpers group colors by spirit family. Use the [web helper](../src/lib/bottles/category-color.ts) and [web color variables](../src/app/globals.css) for current web surfaces.

| Web role | Shipped light | Shipped dark |
| --- | --- | --- |
| `--category-whiskey` | `#E97824` | `#F0934A` |
| `--category-agave` | `#E85D75` | `#EE7F92` |
| `--category-gin` | `#4D9B61` | `#5FB877` |
| `--category-rum` | `#C94B3F` | `#DD6153` |
| `--category-vodka` | `#3D82B8` | `#5A9FD4` |
| `--category-liqueur` | `#8B5AA8` | `#A476C2` |
| `--category-amaro` | `#9B523D` | `#CA775B` |
| `--category-brandy` | `#B87333` | `#CF8C4C` |
| `--category-wine` (legacy CSS) | `#9A4161` | `#B85A7D` |
| `--category-other` | `#6D6A63` | `#8F8B81` |

### 7.2 Usage

Use category color for a photo frame or plate, a swatch beside a category name, or a chart series that denotes a spirit. Print the category name. Use the appropriate ink or paper pairing for text over a category fill and check it at 4.5:1 for normal text. The approved dark-mode work retains category colors and checks their contrast on the new ground.

## 8. Accent and system colors

| Role | Shipped light | Shipped dark | Approved dark |
| --- | --- | --- | --- |
| Focus `--ring` | `#005FCC` | `#4D9FFF` | `#4D9FFF` |
| Success `--success` | `#2F7D4A` | `#4A9C67` | `#2FB15D` |
| Warning `--warning` | `#A86600` | `#C98319` | `#DC8809` |
| Info `--info` | `#246B9B` | `#4589BB` | `#47A1E1` |
| Danger text `--destructive` | `#B42318` | `#D9483A` | `#F77064` |
| Destructive button fill | `#B42318` | `#D9483A` | `#CA3A2F` on planned `--destructive-fill` |
| Inferred data `--inferred` | `#B0410F` | `#E8834F` | Shipped pair |

The approved destructive button uses white text on light and ivory `#FFF8E7` on dark. Keep the button fill and danger text as separate roles. Rust indicates an inferred distillery. System state colors carry their own meaning independently of spirit color.

## 9. Typography

Web uses `--font-sans` for Inter and `--font-display` for Source Serif 4 SemiBold.
Inter ships as two variable fonts for Latin and Latin Extended. The browser
loads the Latin Extended file when it needs those glyphs. The web serif ships
as one Latin-subset file at weight 600 and optical size 36.

iOS uses Inter with Dynamic Type and Source Serif 4 Display SemiBold for headlines. Use tabular numerals for columns of figures. The web **RICKHOUSE** wordmark uses the bundled outlines, with Source Serif 4 SemiBold at optical size 36, weight 600 and tracking +0.038 em. [Brand files](brand/README.md)

### 10. Type scale

| Web token | rem | px at 16 px root |
| --- | --- | --- |
| `--text-xs` | 0.6875 | 11 |
| `--text-sm` | 0.75 | 12 |
| `--text-base` | 1 | 16 |
| `--text-lg` | 1.125 | 18 |
| `--text-xl` | 1.375 | 22 |
| `--text-2xl` | 1.75 | 28 |
| `--text-3xl` | 2.25 | 36 |
| `--text-4xl` | 3 | 48 |
| `--text-5xl` | 4 | 64 |
| `--text-6xl` | 5 | 80 |

### 13. Letter spacing

Web `--tracking-tight` is `-0.025em`, `--tracking-wide` is `0.04em`, and `--tracking-wider` is `0.08em`. Static page headings use `page-title` (uppercase Inter, 12 px at a 16 px root, weight 600, tracking `0.09em`, muted foreground). Named records use a larger Source Serif 4 SemiBold headline and use `page-title` for context above the name where applicable. The active desktop nav link has a 2 px ink underline.

### 14. Line height

Web uses `--leading-tight` (1.05), `--leading-snug` (1.2), `--leading-normal` (1.45) and `--leading-relaxed` (1.65). `page-title` uses 1.2.

## 17. Container widths

Web `--container-page` is 1440 px. The Bulk editor can use the full viewport. Check the top bar and data-sheet workflows at 864 px. The top bar switches below 720 px. Data-sheet rows switch to the stacked label-and-fields layout below 640 px.

## 19. Radius

The web `--radius-sm` value is 4 px and `--radius-md`, `--radius-lg` and `--radius-xl` are zero. Chips and controls with a capsule shape use their component-defined rounding. Use native controls and tap areas on iOS.

## 20. Shadows

Borders, spacing and type provide the default hierarchy. The shipped web theme defines `--shadow-sm` (0 1 px 2 px at 8%), `--shadow-md` (0 4 px 12 px at 10%), and `--shadow-lg` (0 10 px 30 px at 12%) using RGB 23/23/23. The Journal uses a hard offset at 18% foreground in light. Its approved dark counterpart uses black at 55% opacity via a planned `--shadow-offset` token.

## 21. Focus states

Use the semantic ring for keyboard focus. Keep focus visible on inputs, chips, menus and sheets. The Journal rating meter uses a 2 px outline with 4 px offset. Keep validation styling independently recognizable.

## 26. Cards and data sheets

Group content with a rule or a stat strip. Use a card when the content needs its own surface. In the [shipped data-sheet components](../src/components/sheet), rows have a 104 px label column at 640 px and above, 10 px uppercase muted labels, and 25 px chips with 12 px text. Use inline values, a dashed add chip for optional fields, and a small table for repeating values. Bulk editor headers use `--header`.

## 27. Marks

Tape and handwriting identify real bottle facts. The web `--color-tape-*` variables and stave colors are fixed legacy component colors. Keep the meaning available as text. See [the design-system rules for marks](../DESIGN.md#5-marks).

## 41. Bottle status

| Token | Shipped light | Shipped dark |
| --- | --- | --- |
| `--state-open` | `#C96F2F` | `#DD8A4F` |
| `--state-empty` | `#77736B` | `#969184` |
| `--state-special` | `#7B5C91` | `#9576AC` |

Pair status color with a visible mark or label and an accessible name. The fill dial uses a labelled level and a distinct sealed state. [Fill dial design](superpowers/specs/2026-10-27-fill-dial-design.md)

## 42. Charts and Journal ratings

Numbers uses `--viz-surface`, `--viz-grid`, `--viz-accent` and `--viz-accent-soft`, plus category colors where the series represents spirits and semantic series slots otherwise. Link comparisons back to the data and give charts direct labels or a readable table.

The shipped Journal uses the [rating color table](../src/lib/journal/rating.ts). It colors the meter, history bar and trend points, with the numeric rating visible. The light anchors at 0, 2, 4, 6, 8 and 10 are `#6E1218`, `#B5302A`, `#E0662A`, `#EDB233`, `#B4D44A` and `#7FE38D`. The approved dark values at stops 0, 1 and 2 are `#DA2430`, `#D33B3B` and `#D2453F`. Stops 3 through 10 keep their values. [Journal in dark](superpowers/specs/2026-12-07-dark-mode-design.md#8-the-journal-in-dark)

## 43. Dark mode and Increase Contrast

The approved updates in §3.2, §8, §20 and §42 are pending implementation. On web, apply the contrast overrides with `prefers-contrast: more`. On iOS, follow the system appearance with light, dark and High Contrast Color Set variants. Map the page and card colors to base and elevated surfaces. Sheets and popovers use the elevated surface.

| Role | Approved light, Increase Contrast | Approved dark, Increase Contrast |
| --- | --- | --- |
| Primary text | `#14213D` | `#FFF8E7` |
| Muted text | `#222E47` | `#ECE6D8` |
| Hairline and control edge | `#7E848E` | `#7A7C7E` |

The approved dark treatment sets photos on white or paper mats to `brightness(0.96)` in both contrast settings. Category frames and cutouts keep their original brightness. Validate the treatment on actual photos. [Dark-mode photo decision](superpowers/specs/2026-12-07-dark-mode-design.md#4-photos-on-a-white-mat)

## 44. Accessibility contrast

Use at least 4.5:1 for normal text and 3:1 for large text and necessary UI boundaries or meaningful graphics. The approved theme sets normal control edges to at least 3:1 on the card. Structural hairlines may be subtler because they do not identify a control. Check the states on page, card and header, including focus, errors and destructive confirmation. Respect system text size and reduced motion.

## 54. Component guardrails

Start with the shared component and give it a name and a clear keyboard path. Try it at narrow and wide widths with a long name, a missing value, a bad value, and a destructive action.
