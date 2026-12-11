# Paste a maps link (#393, slice 4b)

**Status** · Approved by the owner on 2026-12-10

## What this is for

Someone adding Kings County Distillery can paste the link they already have and start with the name, place, and pin. The store, cooperage, distillery, and company popups offer the same import when adding or editing a record. The website field stays manual.

## What the popup shows

Put **Paste a maps link** above **Name**, with an **Import** button. Pressing Import reads the link and fills the fields that are still empty when it finishes. A name supplied by a picker counts as an existing value. Keep focus in the popup and announce the result near the link field.

**Approved approach.** Keep the review in the same popup. After import, a short line lists what it filled, such as “Filled Name, City, and State. Pin ready.” The fields remain editable. **View pin** opens a small, read-only map when maps are enabled, and **Remove imported pin** drops the pending pin while keeping the filled fields. Saving is the usual Save button.

If the imported address conflicts with a populated place field, keep the current place fields together and hold back the imported pin. Say which field disagrees so the person can clear it and retry, or finish by hand. An import may still fill an empty name. Once a pin is ready, changing City, State, or Country clears it. An online store can take a suggested name and saves without a pin.

## What each link can fill

| Link | Information to use |
| --- | --- |
| Google Maps full link and `maps.app.goo.gl` | The place name and place coordinates when present. If the URL only gives the view centre, mark the suggested pin as approximate. |
| Apple Maps address-bar link | The place name, address, and coordinates carried in the URL. |
| Apple Maps share link | Resolve the redirect and read the place information from Apple’s page. The verified fixture gives the title in Open Graph metadata, coordinates in location metadata, and address lines in the page. If the page cannot be read, say “Couldn't read this Apple link. Paste the one from your address bar instead.” |
| Bing Maps full link | The search text is an editable suggested name. If the coordinates are the map centre, say “From the map centre. Check the pin.” |

When a link gives a pin and no address, Nominatim can fill City, State, and Country. If that lookup returns nothing or geocoding is disabled, the address fields stay as they are and a usable pin is still available. Forward and reverse lookups share the existing request spacing and generic identifying header. Unsupported or unreadable links leave the form usable for manual entry.

## What happens on Save

The import is a preview until Save. Keep the paste in the open popup only. Store the existing name and place fields plus the accepted coordinates. Closing the popup drops the pending import.

Use the existing authenticated save path for the four resources. The server signs a short-lived preview result for the current account, resource, and add or edit target. On Save it verifies the preview and the final normalized place. An accepted pin is written in the same save as the place and takes precedence over automatic lookup. A save without an accepted import follows the existing place-change rules. A late automatic lookup must leave an accepted import pin alone. If the preview expires, ask the person to import again or remove the pending pin, keeping the form open.

## Network and privacy

Parse the URL locally on the server when it carries all the needed information. Fetch a provider page only when the user presses Import and the link requires it. Share the existing connection-time DNS and private-address checks from remote image import. Restrict map fetches to approved HTTPS provider hosts, check each redirect before following it, and cap redirects, time, and response size. Provider requests carry no account cookies, and the app keeps the raw link out of stored records and application logs.

Send only coordinates to Nominatim for reverse lookup. Opening the optional map preview contacts the configured tile host, as existing maps do.

## Verification before release

- Test the five Kings County Distillery links from the handoff as fixtures. These are Google full and short, Apple address-bar and share, and Bing full. Capture only the Apple page fragments the parser needs so automated tests can run offline.
- Test blank and prefilled fields, place conflicts, typing while a request is pending, expiry, a bad link, and a reverse lookup miss. Verify that a saved link pin wins, that editing the place clears it, and that an online store stays unpinned.
- Test the provider boundary and redirect checks with controlled responses. Verify that only the intended requests go out and that the pasted URL stays out of persistence.

**Fixtures.** [Five Kings County Distillery links](../../../src/lib/map-link/__tests__/fixtures/kings-county-distillery.json) and [minimal Apple share landing page](../../../src/lib/map-link/__tests__/fixtures/2026-12-10-map-link-import-apple-share.html). The Google short-link fixture drops per-request tracking from the observed redirect. The Apple and Bing fixtures preserve the different postal codes each provider returned.
