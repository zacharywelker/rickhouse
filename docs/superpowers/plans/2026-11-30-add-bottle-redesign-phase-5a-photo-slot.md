# Add bottle phase 5A: the one photo slot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the Add bottle page, one "+ Photo" slot (paste, drop, click, right-click) that checks a pasted link on the server, keeps the download until Save, and attaches each photo to the label or to this bottle only.

**Architecture:** A filesystem staging area (no table, no migration) holds a checked link's bytes under an owner-scoped token; a small stage route downloads once and serves the preview; the two existing photo routes (`/api/expressions/[id]/photo`, `/api/bottles/[id]/images`) accept a `staged` token instead of a second download, **claiming it atomically** (a rename, so two saves racing for one token cannot both have it) and giving it back if the save fails. A client `PhotoSlot` replaces the label `PhotoBox` and the "Bottle photos" block in the Add page's data-sheet look. The label gallery, hiding and per-bottle order are 5B and 5C, not here.

**Tech Stack:** Next.js App Router route handlers, `sharp` (already used), the existing `fetchRemoteImage` (SSRF guard), Radix ContextMenu (`src/components/ui/context-menu.tsx`), vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-23-add-bottle-redesign-design.md` section 11 (11.1, 11.2, 11.4 first and second bullets); mockup `2026-11-23-add-bottle-redesign/photo-flow.html`.

## Global Constraints

- Photos live on the uploads volume with UUID names; nothing from a filename reaches disk (`src/lib/images.ts` header).
- A link is only ever downloaded by `fetchRemoteImage` (http(s) only, private addresses refused after every redirect, 15 s timeout, 10 MB cap).
- ⌘V / Ctrl+V is **ignored while a text field, textarea or contenteditable has the cursor**.
- Right-click Paste uses the async Clipboard API, which needs a secure context: detect with `window.isSecureContext`; on plain HTTP the menu says "To paste, press ⌘V" (greyed) and offers nothing that then fails.
- A new label's first photo is the label's hero photo. If it is attached to the bottle only, the label has no photo yet. On an existing label the first photo defaults to this bottle.
- Vintage photos are not shown on the add page.
- A file chosen from disk stays in the browser until Save; only a checked link is staged on the server.
- A staged photo that is never saved expires (24 h) and is swept.
- No new migration. The phone API is unchanged.
- **Bottle-only is explicit.** The bottle route today copies a bottle\'s first photo to a label that has none. The slot sends `bottleOnly=1` so "Attach to this bottle only" leaves the label without one; old-look and phone callers send nothing and keep today\'s behaviour.
- **A label takes one photo in 5A** (`expressions.photo_path` is one column and the label route replaces it): attaching a second photo to the label demotes the first, for an existing label as well as a new one (the model enforces it; the gallery is 5B).
- **A link is validated by decoding every pixel** (`sharp(...).stats()`), not by its header, and a type no browser draws (TIFF, HEIC) is previewed as a WebP while the staged bytes stay as they came.
- **Photo order is the order sent**: the bottle route reads its form entries in order, so a staged link and a file keep the order they sit in on the page and the first is the hero.
- **Save waits for a pending link check**, and a check that finishes after its slot is gone is dropped.
- The new Add page look only; the old look and the New Label page (`PhotoBox`) are untouched in 5A.

## Review Focus

- A token from another account must never read or save a staged photo (owner hash checked on read, claim and delete).
- A staged token used twice, **including by two overlapping requests** (double-click Save), must not save twice or crash: the first claim wins, the loser gets "no longer available", and a failed save gives the photo back. A concurrent-claim test pins it.
- A pasted link that is a web page, an image over 10 MB, a 404, a redirect to a private address, or not a URL at all each show their own warning under the slot and add nothing.
- Pasting into Brand / Name / any text field must not add a photo.
- Save with a photo whose upload fails must still create the bottle and say so on its page (today's `?photos=failed` / `?labelPhoto=failed`).
- A label photo replaced at Save deletes the old file (the route already does); a bottle-only photo does not touch the label.

## File Structure

- Create `src/lib/photo-staging.ts`: stage, read, delete and sweep staged bytes. One job: owner-scoped temporary storage.
- Create `src/lib/__tests__/photo-staging.test.ts`.
- Create `src/app/api/photos/stage/route.ts`: `POST` (link in, token and preview out) and `GET ?token=` (preview bytes).
- Modify `src/app/api/expressions/[id]/photo/route.ts` and `src/app/api/bottles/[id]/images/route.ts`: accept `staged`.
- Create `src/components/photos/photo-slot.tsx`: the slot, its list, paste / drop / click / context menu, warnings.
- Create `src/lib/photos/photo-slot-model.ts`: pure reducer for the list (add, remove, attach, hero) and the default attachment rule; with tests.
- Modify `src/components/catalog/catalog-bottle.tsx`: use the slot in the sheet look; Save uploads by attachment.
- Create `e2e/photo-slot.spec.ts`.

### Task 1: Staging storage

**Files:** Create `src/lib/photo-staging.ts`; Test `src/lib/__tests__/photo-staging.test.ts`.

**Interfaces:**
- Produces: `stageBytes(ownerId: string | number, bytes: Buffer, contentType: string): Promise<string>` returns a token; `claimStaged(ownerId, token): Promise<Claim | null>` where `Claim = { bytes; contentType; done(); release() }` (a rename to a held name, so only one caller can win; `done` removes it, `release` puts it back); `readStaged(ownerId: string, token: string): Promise<{ bytes: Buffer; contentType: string } | null>`; `deleteStaged(ownerId: string, token: string): Promise<void>`; `sweepStaged(maxAgeMs?: number): Promise<number>`; `STAGING_MAX_AGE_MS = 24 * 60 * 60 * 1000`.

- [ ] **Step 1: Write the failing tests** (a temp `UPLOAD_DIR` per test): `stageBytes` then `readStaged` returns the bytes and type; another owner's `readStaged` of the same token is `null`; a token with `/` or `..` is `null` (no path traversal); `deleteStaged` then `readStaged` is `null` and a second delete does not throw; `sweepStaged(0)` removes everything, `sweepStaged(24h)` keeps a fresh file.
- [ ] **Step 2: Run** `npx vitest run src/lib/__tests__/photo-staging.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the four functions in `src/lib/photo-staging.ts`. Files go in `<uploads>/staging/`, named `<ownerId>.<uuid>.<ext>`; the token is `<uuid>` and the lookup is by that exact name pattern (validate the token with `/^[0-9a-f-]{36}$/`). Reuse `resolveUpload` and the `ACCEPTED` extension map from `src/lib/images.ts` (export what is needed).
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(photos): owner-scoped staging for checked links`.

### Task 2: The stage route

**Files:** Create `src/app/api/photos/stage/route.ts`; Test in `src/lib/__tests__/photo-staging.test.ts` for the warning mapper.

**Interfaces:**
- Consumes: Task 1; `fetchRemoteImage` (`src/lib/remote-image.ts`); `requireSession`.
- Produces: `POST /api/photos/stage` with JSON `{ url: string }` returns `{ ok: true; token: string; previewUrl: string } | { ok: false; warning: string }`; `GET /api/photos/stage?token=<t>` returns the image bytes with its content type, 404 for another account's or an unknown token. `photoWarning(error: unknown): string` exported from `src/lib/photo-staging.ts` maps `ImageError` messages to the four spec warnings (not a link; could not download the link; the link is a web page, not a photo; the file is not an image) and any other error to "Could not download that link."

- [ ] **Step 1: Write the failing test** for `photoWarning`: each of `fetchRemoteImage`'s `ImageError` messages maps to exactly one of the four warnings; a non-ImageError maps to the download warning.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** `photoWarning` and the route. `POST` validates the body, calls `fetchRemoteImage`, then verifies the bytes decode with `sharp(bytes).metadata()` (a decode failure is "the file is not an image"), calls `stageBytes`, and sweeps stale files (`sweepStaged()`, fire and forget). `GET` reads with the session user's id.
- [ ] **Step 4: Run the tests; manually** `curl` is not needed, Task 6 covers the route end to end.
- [ ] **Step 5: Commit** `feat(photos): check a pasted link once and keep the download`.

### Task 3: The photo routes take a staged token

**Files:** Modify both photo routes.

**Interfaces:**
- Consumes: `readStaged`, `deleteStaged`.
- Produces: form field `staged` (a token) accepted by `POST /api/expressions/[id]/photo` (one) and `POST /api/bottles/[id]/images` (any number, read in order with `images` files), used in place of `imageUrl`; the claim is held through storing, `done()` after the row is written, `release()` on failure; the bottle route also takes `bottleOnly=1`; an unknown or foreign token returns `{ ok: false, error: "That photo is no longer available. Add it again." }`.

- [ ] **Step 1: Write the failing e2e** in Task 6's spec for "a staged link saves without a second download" (the link server is hit once).
- [ ] **Step 2: Implement** in both routes: if `staged` is present, `readStaged(user.id, token)` supplies the bytes and content type to `storeBottleImageBytes`; no `fetchRemoteImage`.
- [ ] **Step 3: Commit** `feat(photos): save a staged photo without downloading it again`.

### Task 4: The slot's model

**Files:** Create `src/lib/photos/photo-slot-model.ts`; Test `src/lib/photos/__tests__/photo-slot-model.test.ts`.

**Interfaces:**
- Produces: `type SlotPhoto = { id: string; source: { kind: "file"; file: File } | { kind: "staged"; token: string; url: string }; previewUrl: string; attach: "label" | "bottle" }`; `addPhoto(list: SlotPhoto[], photo: Omit<SlotPhoto, "attach">, ctx: { newLabel: boolean; labelHasPhoto: boolean }): SlotPhoto[]` (defaults: new label and no label photo yet in the list gives `label`, otherwise `bottle`); `setAttach(list, id, attach, ctx)`; `makeHero(list, id)` moves it to the front and, on a new label, attaches it to the label; `removePhoto(list, id)`; `labelPhoto(list): SlotPhoto | undefined` (the first `label` one; a new label takes one label photo, so attaching a second to the label moves the first to `bottle`).

- [ ] **Step 1: Write the failing tests** for each rule above, including "a new label's first photo is the label's", "attach to bottle only leaves the label without one", "attaching a second photo to the label demotes the first", "an existing label's first photo defaults to the bottle".
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the pure functions. **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(photos): the slot's rules as a pure model`.

### Task 5: The PhotoSlot component

**Files:** Create `src/components/photos/photo-slot.tsx`.

**Interfaces:**
- Consumes: Task 2's stage route, Task 4's model, `ContextMenu*`, `CHIP`/`ADD_CHIP` styles.
- Produces: `PhotoSlot({ value: SlotPhoto[]; onChange: (update: (previous: SlotPhoto[]) => SlotPhoto[]) => void; newLabel: boolean; frame: { hex: string; dark: boolean }; onCheckingChange?: (checking: boolean) => void })`. Renders the framed "+ Photo" box (category colour, `--photo-ink` for the words) with "Ctrl+V to paste" (⌘V on a Mac) beneath, thumbnails after the first with a "label" or "bottle" tag, a dashed "+" to add another, a warning line under the slot.

- [ ] **Step 1: Write the failing e2e tests** (Task 6) before the component.
- [ ] **Step 2: Implement** the ways in: a `paste` listener on `document` that returns early when `event.target` is an input, textarea, select or contenteditable; an image on the clipboard becomes a `file` photo, plain text that looks like a URL calls the stage route and becomes a `staged` photo (the warning shows if it fails); drop on the slot; click opens the file picker; right-click opens the menu: Paste (async Clipboard API when `window.isSecureContext`, else a greyed "To paste, press ⌘V"), then on a photo: Attach to the label, Attach to this bottle only, Make hero photo, Remove.
- [ ] **Step 3: Run the e2e. Step 4: Commit** `feat(photos): the one photo slot`.

### Task 6: Use it on the Add page, and the end-to-end

**Files:** Modify `src/components/catalog/catalog-bottle.tsx`; Create `e2e/photo-slot.spec.ts`.

- [ ] **Step 1: Write `e2e/photo-slot.spec.ts`** (new look; the stage route is mocked at the browser, because the link guard rightly refuses a local server and a browser-side route cannot intercept the server-side fetch; the saved bytes are a file staged on disk the way the route writes it. The guard itself, including the private-address cases, is unit-tested.): pasting a link adds a thumbnail and the link server is hit once; pasting into the Name field adds nothing; a web-page link, a 404 and a private-address link each show their warning; dropping a file adds it; "Attach to this bottle only" on a new label saves a label with no photo and a bottle with one; a staged photo is saved with no second download; the staged file is gone after Save; Save with a failing upload still creates the bottle (`?photos=failed`).
- [ ] **Step 2: Replace** in the sheet look the label `PhotoBox` (`photoSlot` prop of `ExpressionFields`) and the "Bottle photos" `Section` with one `PhotoSlot` placed where the label photo column is; keep the old look's two controls as they are. State: `slotPhotos: SlotPhoto[]` replacing `labelPhotoFile`/`labelPhotoLink`/`photos`/`photoLink` for the sheet look.
- [ ] **Step 3: Save**: after the bottle exists, upload each photo to the route its `attach` names (`/api/expressions/<id>/photo` for the label one, `/api/bottles/<id>/images` for the rest), sending `photo` / `images` for a file and `staged` for a staged one; keep the `photos=failed` / `labelPhoto=failed` query on any failure.
- [ ] **Step 3: Run** `npx playwright test e2e/photo-slot.spec.ts e2e/catalog.spec.ts` against a scratch database. Expected: the new specs pass; catalog.spec keeps only its three known failures.
- [ ] **Step 4: Commit** `feat(add-bottle): the photo slot on the Add page`.

## Not in 5A

The label gallery and hero flag (5B), hiding a label photo for one bottle and the per-bottle order (5C), vintage photos (5D), the New Label page's photo box and the bottle page's photo controls (they keep today's controls), the iOS camera flow.

## Self-review

Spec coverage: 11.1 (slot, ways in, ⌘V rule, secure-context rule, label/bottle tags, right-click menu without "Hide" and "Make hero" ordering beyond the first photo) is Tasks 4 and 5; 11.2 (server check, warnings, keep the download until Save) is Tasks 1 to 3; 11.4's first two bullets are Task 4's defaults. Gaps by design: hide, per-bottle order, gallery (5B/5C). Type names are consistent across tasks (`SlotPhoto`, `stageBytes`, `readStaged`, `photoWarning`). Proportion: about 120 lines against a spec section of about 40.
