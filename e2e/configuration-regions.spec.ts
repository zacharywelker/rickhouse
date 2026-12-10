import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { ADMIN, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { startStubGeo } from "./support/stub-geo";
import { assertThrowawayDatabase } from "./support/tournament-field";

test.describe.configure({ mode: "serial" });

let stub: Awaited<ReturnType<typeof startStubGeo>>;

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  stub = await startStubGeo(1971);
});

test.afterAll(async () => {
  await stub?.close();
});

test("filters stores by place precision and searches within that class", async ({ page }) => {
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  const city = "Precision City";
  const state = "Precision State";
  const country = "Precision Country";
  const empty = "Precision Empty";
  const online = "Precision Online";
  let counts: { all: number; city: number; state: number; country: number; none: number };
  let noPlaceNames: string[];

  try {
    await db`
      INSERT INTO stores (owner_id, name, slug, city, state, country, is_online)
      SELECT users.id, v.* FROM users CROSS JOIN (VALUES
        (${city}, 'precision-city', 'Louisville', 'Kentucky', 'USA', false),
        (${state}, 'precision-state', null, 'Kentucky', null, false),
        (${country}, 'precision-country', null, null, 'Scotland', false),
        (${empty}, 'precision-empty', null, null, null, false),
        (${online}, 'precision-online', 'Edinburgh', null, 'Scotland', true)
      ) AS v(name, slug, city, state, country, is_online)
      WHERE users.username = ${ADMIN.username}
    `;
    const [result] = await db<typeof counts[]>`
      SELECT count(*)::int AS "all",
             count(*) FILTER (WHERE NOT is_online AND city IS NOT NULL)::int AS city,
             count(*) FILTER (WHERE NOT is_online AND city IS NULL AND state IS NOT NULL)::int AS state,
             count(*) FILTER (WHERE NOT is_online AND city IS NULL AND state IS NULL AND country IS NOT NULL)::int AS country,
             count(*) FILTER (WHERE is_online OR (city IS NULL AND state IS NULL AND country IS NULL))::int AS none
      FROM stores WHERE owner_id = (SELECT id FROM users WHERE username = ${ADMIN.username})
    `;
    counts = result!;
    const rows = await db<{ name: string }[]>`
      SELECT name::text FROM stores
      WHERE owner_id = (SELECT id FROM users WHERE username = ${ADMIN.username})
        AND (is_online OR (city IS NULL AND state IS NULL AND country IS NULL))
      ORDER BY name
    `;
    noPlaceNames = rows.map(({ name }) => name);
  } finally {
    await db.end();
  }

  await signIn(page);
  await page.goto("/admin/stores");

  const filter = page.getByRole("group", { name: "Place precision" });
  const button = (label: string, count: number) => filter.getByRole("button", { name: `${label} (${count})`, exact: true });
  const stateOnly = button("State only", counts.state);
  const noPlace = button("No place", counts.none);
  const all = button("All", counts.all);
  const rows = page.getByRole("table").getByRole("rowgroup").last().getByRole("row");
  const names = rows.getByRole("cell").and(page.locator("td:first-child"));

  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(noPlace).toBeVisible();
  await expect(button("City", counts.city)).toBeVisible();
  await expect(stateOnly).toBeVisible();
  await expect(button("Country only", counts.country)).toBeVisible();

  await stateOnly.click();
  await expect(stateOnly).toHaveAttribute("aria-pressed", "true");
  await expect(names).toHaveText([state]);

  await noPlace.click();
  await expect(names).toHaveText(noPlaceNames);
  const search = page.getByRole("searchbox", { name: "Search stores" });
  await search.fill("Precision Online");
  await expect(names).toHaveText([online]);
  await search.fill("Precision City");
  await expect(rows).toHaveCount(0);
  await search.clear();

  await all.click();
  await expect(rows).toHaveCount(counts.all);
});
