import { beforeEach, expect, it, vi } from "vitest";
import { previewMapLinkAction } from "@/app/(app)/admin/actions";

const mocks = vi.hoisted(() => ({ session: vi.fn(), location: vi.fn(), resolve: vi.fn(), reverse: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireSession: mocks.session }));
vi.mock("@/lib/map/current-place", () => ({ currentLocation: mocks.location }));
vi.mock("@/lib/map-link/resolve", () => ({ resolveMapLink: mocks.resolve }));
vi.mock("@/lib/geocode", () => ({ reverseGeocodePlace: mocks.reverse }));
vi.mock("@/lib/admin/registry", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ SESSION_SECRET: "test-only-secret-for-an-import-preview" }) }));

const fields = { name: "", city: "", state: "", country: "" };
const pin = { latitude: 40.7, longitude: -73.98, approximate: false };
const input = new FormData();
input.set("mapsLink", "https://maps.apple.com/place?name=Place");
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ id: 7 });
});

it("checks edit ownership before reading a provider link", async () => {
  mocks.location.mockResolvedValue(null);
  expect(await previewMapLinkAction("stores", 42, input, fields)).toMatchObject({ ok: false });
  expect(mocks.location).toHaveBeenCalledWith("stores", 42, 7);
  expect(mocks.resolve).not.toHaveBeenCalled();
});

it("uses a supplied address without reverse geocoding and returns a signed preview", async () => {
  mocks.resolve.mockResolvedValue({ ok: true, provider: "apple", details: { name: "Place", address: "299 Sands St, Brooklyn, NY 11205, United States", pin } });
  expect(await previewMapLinkAction("stores", null, input, fields)).toMatchObject({
    ok: true, preview: { token: expect.any(String), place: { city: "Brooklyn", state: "New York", country: "USA" } },
  });
  expect(mocks.reverse).not.toHaveBeenCalled();
});

it("keeps a usable pin when reverse geocoding misses", async () => {
  mocks.resolve.mockResolvedValue({ ok: true, provider: "google", details: { name: "Place", address: null, pin } });
  mocks.reverse.mockResolvedValue(null);
  expect(await previewMapLinkAction("stores", null, input, fields)).toMatchObject({
    ok: true, preview: { token: expect.any(String), place: { city: null, state: null, country: null } },
  });
  expect(mocks.reverse).toHaveBeenCalledExactlyOnceWith(pin);
});
