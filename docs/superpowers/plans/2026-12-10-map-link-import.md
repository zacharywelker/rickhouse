# Maps Link Import Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task. Write the tests first and check each box only after its result is verified.

**Goal** · A pasted maps link suggests the name, place, and pin in the store, cooperage, distillery, and company popups.

**Architecture** · Pure parsers interpret URLs and a bounded Apple HTML response. A server resolver handles approved redirects and optional reverse geocoding. The popup sends the link as form data to keep it out of development action logs and shows the result inline for review. The existing authenticated save writes an accepted import pin with the record.

**Tech stack** · Next.js server actions, TypeScript, the installed `node-html-parser`, Node crypto, Undici, Vitest, and Playwright.

**Spec** · [Approved slice 4b design](../specs/2026-12-10-map-link-import-design.md).

## Global constraints

- Base the work on `main`. Slice 4b uses the existing pin fields and map component from 4a-1. Keep slice 4a-2 and PR #503 separate.
- Only explicit Import submits a link. Keep the paste out of saved records and logs. Use the existing settings, place normalization, popup save paths, and confirmed pin rules.
- Use the existing dependencies and schema. Automated parser and browser tests use local fixtures or stubs. Run Node 22. Use a migrated throwaway Postgres database for integration and Playwright tests.
- Provider requests use HTTPS, exact approved hosts, bounded redirects and responses, and the shared connection-time DNS guard. Forward and reverse geocoders share the existing 1,100 ms spacing.

## Review focus

- Google can give both a view centre and a place pin. The place pin wins and the centre alone is approximate.
- Apple share can land on an address-bar URL with only a place ID. The real landing HTML supplies the place metadata and address lines.
- Browser edits while a request is pending must survive. Incompatible place fields must never receive a mismatched pin.
- A preview belongs to one account, resource, and add or edit target. Expired imports and late geocoding jobs must preserve the intended coordinates and owner scope.
- Online stores, disabled geocoding, and failed provider lookups keep their normal ways to fill or save the form.

## Task 1 · Parse the five saved link formats offline

**Files**
- Add `src/lib/map-link/parse.ts`, `src/lib/map-link/__tests__/parse.test.ts`, and the two saved files in `src/lib/map-link/__tests__/fixtures/`. Name the JSON fixture `kings-county-distillery.json`.

**Interface**
- Export `MapProvider = "apple" | "google" | "bing"`, `MapLinkPin = { latitude: number; longitude: number; approximate: boolean }`, and `MapLinkDetails = { name: string | null; address: string | null; pin: MapLinkPin | null }`.
- Export `parseMapLink(input: string): ParsedMapLink`. The result is `{ kind: "details"; provider: MapProvider; details: MapLinkDetails }`, `{ kind: "resolve"; provider: "apple" | "google"; url: URL }`, or `{ kind: "error"; reason: "invalid-link" | "unsupported-link" | "unreadable-link" }`.
- Export `parseApplePlaceHtml(html: string): MapLinkDetails | null` and `parseProviderUrl(input: string): URL | null` for the resolver. These functions do no network work.

- [x] Write the five fixture tests. Assert the Google place pin beats the `@` centre in both full links. Verify the supplied Apple URL and share landing metadata independently, including the two different source precisions. Assert the Bing fixture uses the separate name and address and marks `cp` approximate. Cover allowed URL classes, unknown provider, malformed and incomplete links, coordinate bounds, an approximate Google centre, and incomplete Apple markup.
- [x] Run `npx vitest run src/lib/map-link/__tests__/parse.test.ts` and observe missing parser failures.
- [x] Implement the parsers with the installed HTML parser for Apple. Keep an Apple share path and an Apple landing URL with just a place ID as resolution requests. Parse Google share results by feeding the verified target back into the same URL parser.
- [x] Rerun the parser tests, TypeScript, and lint. Check that removing Google’s place-pin precedence fails the Google fixture test.
- [x] Commit `feat: parse maps-link import fixtures offline (#393)`.

## Task 2 · Resolve approved provider redirects

**Files** · Add `src/lib/guarded-network.ts`, `src/lib/map-link/resolve.ts`, and `src/lib/map-link/__tests__/resolve.test.ts`. Update `src/lib/remote-image.ts` and preserve its existing tests.

**Interface** · `resolveMapLink(input: string, deps?): Promise<{ ok: true; provider: MapProvider; details: MapLinkDetails } | { ok: false; message: string }>`. A test dependency supplies a single HTTP response at a time. Production supplies the guarded Undici transport.

- [x] Write tests for no request when a full URL already contains details, the Google 302, the Apple 301 followed by its HTML, failure copy for an unreadable Apple page, and a bounded redirect loop, timeout, and oversized body. Assert that disallowed destinations are rejected before any transport call and that approved destinations still use the connection-time guard.
- [x] Run the resolver tests and observe the expected failure.
- [x] Extract the existing guarded DNS transport without changing the photo importer’s scheme support or error copy. Validate approved hosts and the provider route on every hop, reject user information and non-default ports, and use at most four redirects, a five-second total deadline, and a 1 MiB Apple HTML ceiling. Configure these last two limits in the resolver and cover the boundaries with injected responses. Ignore bodies on redirects, send only the required headers, and require HTML for the Apple document.
- [x] Run the resolver and remote-image tests. Mutation-check the per-hop check, then commit `feat: resolve approved map provider links (#393)`.

## Task 3 · Prepare a place proposal and a signed preview

**Files** · Add `src/lib/map-link/address.ts`, `merge.ts`, `preview-token.ts`, and corresponding tests under `src/lib/map-link/__tests__/`. Update `src/lib/geocode.ts` and `src/app/(app)/admin/actions.ts`. Extend the existing geocoder tests.

**Interface** · `proposeMapImport(current, details, { online }): ImportProposal` is pure and returns the suggested values, filled fields, conflict fields, and accepted pin. `previewMapLinkAction(resource, id, linkForm, current)` returns an error or the resolved proposal and optional signed token. Reuse `Location` and `PinnableResource`.

- [x] Write tests for both supplied US address strings, structured reverse lookup, disabled geocoding, and shared forward/reverse spacing. Cover conflict normalization, filled-only-when-blank behavior, setter-safe late responses, and an online store. Test token expiry, changed content, owner/resource/target mismatch, and final place mismatch.
- [x] Run the new tests and observe the expected failures.
- [x] Map provider address text conservatively to place fields. Reverse a valid pin only when the provider supplied no address. Send only coordinates to the configured reverse endpoint. Normalize using the existing place helpers and leave uncertain fields blank.
- [x] Authenticate the preview action and check edit ownership before requesting providers. Sign only the validated coordinates, normalized final place, owner, target, and expiry. Use the server session secret and a separate purpose for import preview tokens. Keep the raw URL out of the token and persistence.
- [x] Verify the relevant tests and mutation-check ownership and expiry. Commit `feat: preview a maps-link import (#393)`.

## Task 4 · Save the accepted pin with the record

**Files** · Update `src/app/(app)/admin/actions.ts`, `src/lib/admin/registry.ts`, and `src/lib/map/pin.ts` if its existing stale-job condition needs adjustment. Add `src/lib/admin/__tests__/map-link-save.integration.test.ts`.

- [x] Write PostgreSQL integration tests for add and edit on the four resources, a legitimate import replacing an existing pin, import without a city, an online store, an invalid or stale preview, and an earlier geocode completing after an import.
- [x] Run the integration tests against scratch Postgres and observe the expected failures.
- [x] Validate the import token on the authenticated save path and compare its normalized place after the resource’s usual validation. Pass verified coordinates as a typed server argument to the applicable registry save. Write coordinates with the rest of the record using its existing insert, update, or transaction. Suppress automatic geocoding for an accepted pin, and preserve the current geocoding path for other saves. Return an actionable popup error if the submitted preview is invalid or expired.
- [x] Rerun the suite with the existing pin-clearing coverage and mutation-check the old lookup race. Commit `feat: save imported map pins with their place (#393)`.

## Task 5 · Add inline import to the four popups

**Files** · Add `src/components/admin/popups/map-link-import.tsx` and `use-map-link-import.ts`. Update the four dialogs in that directory. Reuse `place-fields.tsx` and `src/components/map/place-map-lazy.tsx`. Add `e2e/configuration-map-link-import.spec.ts`.

- [x] Write Playwright coverage against controlled provider and geocoder responses. Exercise import on add and edit, a picker’s prefilled name, typing before a result arrives, conflicts, removing a pin, changing place fields, manual fallback, Online, and saving after viewing the pin. Confirm that the fetched link is absent from record fields and raw URLs are absent from the persisted result.
- [x] Run the spec and observe the missing import control.
- [x] Put the field first in each popup. Keep the request and imported state within the mounted popup. Recompute the merge from the live fields when the response returns. If the normalized place no longer matches the signed preview, keep the field edits and offer to import again before accepting a pin. Keep Save on the existing paths. Reuse the read-only map for the optional pin preview and announce changes without moving focus away from an active field.
- [x] Run the spec, the relevant configuration and pin browser specs, targeted integration tests, `npx vitest run src scripts`, TypeScript, and lint. Mutation-check late edits and removing the pin. Commit `feat: import maps links in configuration popups (#393)`.
