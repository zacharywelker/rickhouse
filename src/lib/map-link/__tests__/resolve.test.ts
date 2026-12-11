import dns from "node:dns";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveMapLink } from "../resolve";
import { fixtures } from "./fixtures/kings-county-distillery.json";

vi.mock("server-only", () => ({}));

const { transport } = vi.hoisted(() => ({ transport: vi.fn() }));

// Keep the real connection-time lookup and substitute the socket-opening transport.
vi.mock("undici", () => ({
  Agent: class {
    constructor(readonly options: { connect: { lookup: typeof dns.lookup } }) {}
  },
  fetch: transport,
}));

function fixture(id: string) {
  const value = fixtures.find((item) => item.id === id);
  if (!value) throw new Error(`Missing fixture ${id}`);
  return value;
}

const google = fixture("google-short");
const apple = fixture("apple-share");
const appleHtml = readFileSync(new URL(`./fixtures/${apple.response!.landingFixture!}`, import.meta.url), "utf8");
const appleError = { ok: false, message: "Couldn't read this Apple link. Paste the one from your address bar instead." };
const maxBodyBytes = 1024 * 1024;
const html = (body: string | ReadableStream<Uint8Array>) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
const redirect = (location: string, status = 302, body: ReadableStream<Uint8Array> | null = null) =>
  new Response(body, { status, headers: { location } });
const request = () => vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();

afterEach(() => {
  vi.restoreAllMocks();
  transport.mockReset();
});

describe("resolveMapLink", () => {
  it.each(["apple-address-bar", "google-full", "bing-full"])("parses %s without a request", async (id) => {
    const fetchResponse = request();
    const { url, expected } = fixture(id);

    expect(await resolveMapLink(url, { fetchResponse })).toMatchObject({
      ok: true,
      details: { name: expected.name, pin: { latitude: expected.latitude, longitude: expected.longitude } },
    });
    expect(fetchResponse).not.toHaveBeenCalled();
  });

  it("parses the Google redirect's place pin without fetching its landing page", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const fetchResponse = request().mockResolvedValueOnce(redirect(google.response!.location, 302, body));

    expect(await resolveMapLink(google.url, { fetchResponse })).toMatchObject({
      ok: true, provider: "google",
      details: { pin: { latitude: 40.6996011, longitude: -73.9802022, approximate: false } },
    });
    expect(fetchResponse).toHaveBeenCalledExactlyOnceWith(new URL(google.url), {
      redirect: "manual", signal: expect.any(AbortSignal),
      headers: { Accept: "text/html", "User-Agent": expect.stringContaining("Rickhouse") },
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("reads Apple's verified HTML only after following the approved share redirect", async () => {
    const fetchResponse = request()
      .mockResolvedValueOnce(redirect(apple.response!.location, 301))
      .mockResolvedValueOnce(html(appleHtml));

    expect(await resolveMapLink(apple.url, { fetchResponse })).toEqual({
      ok: true, provider: "apple",
      details: {
        name: "Kings County Distillery",
        address: "299 Sands St, Brooklyn, NY 11205, United States",
        pin: { latitude: 40.6996254, longitude: -73.9802384, approximate: false },
      },
    });
    expect(fetchResponse.mock.calls.map(([url]) => url.href)).toEqual([apple.url, apple.response!.location]);
    expect(fetchResponse.mock.calls[0]![1].signal).toBe(fetchResponse.mock.calls[1]![1].signal);
  });

  it.each([
    "https://example.test/maps/place/Unapproved",
    "https://www.google.com/help",
    "https://www.google.com:8443/maps/place/Unapproved",
    "https://user@www.google.com/maps/place/Unapproved",
    "https://maps.apple.com/place?name=Unapproved",
  ])("stops before requesting or trusting redirect destination %s", async (location) => {
    const fetchResponse = request().mockResolvedValueOnce(redirect(location));

    expect(await resolveMapLink(google.url, { fetchResponse })).toMatchObject({ ok: false });
    expect(fetchResponse).toHaveBeenCalledOnce();
  });

  it("rejects an unapproved input without calling the transport", async () => {
    const fetchResponse = request();
    expect(await resolveMapLink("https://example.test/maps/place/Unapproved", { fetchResponse })).toMatchObject({ ok: false });
    expect(fetchResponse).not.toHaveBeenCalled();
  });

  it("follows four redirects but declines the fifth", async () => {
    const redirects = (count: number) => {
      const fetchResponse = request();
      for (let index = 0; index < count; index++) {
        fetchResponse.mockResolvedValueOnce(redirect(`/hop-${index}`));
      }
      return fetchResponse.mockResolvedValueOnce(redirect(google.response!.location));
    };
    const withinLimit = redirects(3);
    expect(await resolveMapLink(google.url, { fetchResponse: withinLimit })).toMatchObject({ ok: true });
    expect(withinLimit).toHaveBeenCalledTimes(4);
    const overLimit = redirects(4);
    expect(await resolveMapLink(google.url, { fetchResponse: overLimit })).toMatchObject({ ok: false });
    expect(overLimit).toHaveBeenCalledTimes(5);
    expect(overLimit.mock.calls[1]![0].href).toBe("https://maps.app.goo.gl/hop-0");
  });

  it("shares a five-second deadline across redirects and fails when that deadline expires", async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    const fetchResponse = request()
      .mockResolvedValueOnce(redirect("/second"))
      .mockImplementationOnce(async (_url, init) => {
        expect(init.signal).toBe(deadline.signal);
        deadline.abort(new DOMException("Timed out", "TimeoutError"));
        return redirect(google.response!.location);
      });

    expect(await resolveMapLink(google.url, { fetchResponse })).toMatchObject({ ok: false });
    expect(timeout).toHaveBeenCalledExactlyOnceWith(5000);
    expect(fetchResponse.mock.calls[0]![1].signal).toBe(deadline.signal);
  });

  it.each([
    () => html("<title>Apple Maps</title>"),
    () => new Response(appleHtml, { headers: { "content-type": "application/json" } }),
    () => new Response(null, { status: 404 }),
  ])("uses the Apple address-bar fallback when the landing response cannot be read", async (response) => {
    const fetchResponse = request().mockResolvedValueOnce(redirect(apple.response!.location, 301))
      .mockImplementationOnce(async () => response());

    expect(await resolveMapLink(apple.url, { fetchResponse })).toEqual(appleError);
  });

  it("allows one MiB of Apple HTML but cancels a stream that crosses that limit", async () => {
    const atLimit = request().mockResolvedValueOnce(html(appleHtml.padEnd(maxBodyBytes)));
    expect(await resolveMapLink(apple.response!.location, { fetchResponse: atLimit })).toMatchObject({ ok: true });

    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(maxBodyBytes));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    const oversized = request().mockResolvedValueOnce(html(stream));
    expect(await resolveMapLink(apple.response!.location, { fetchResponse: oversized })).toEqual(appleError);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("cancels a stalled Apple body when the original deadline expires", async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        deadline.abort(new DOMException("Timed out", "TimeoutError"));
      },
      cancel,
    });
    const fetchResponse = request().mockResolvedValueOnce(html(stream));

    expect(await resolveMapLink(apple.response!.location, { fetchResponse })).toEqual(appleError);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("uses the connection-time DNS guard for an approved provider without exposing a connection", async () => {
    const lookup = vi.spyOn(dns, "lookup").mockImplementation(((
      _host: string,
      _options: dns.LookupAllOptions,
      done: (error: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void,
    ) => {
      done(null, [{ address: "127.0.0.1", family: 4 }]);
    }) as typeof dns.lookup);
    transport.mockImplementation(async (url: URL, options: { dispatcher: { options: { connect: { lookup: typeof dns.lookup } } } }) => {
      await new Promise<void>((resolve, reject) => {
        options.dispatcher.options.connect.lookup(url.hostname, { all: true }, (error) => error ? reject(error) : resolve());
      });
      return redirect(google.response!.location);
    });

    expect(await resolveMapLink(google.url)).toMatchObject({ ok: false });
    expect(lookup).toHaveBeenCalledExactlyOnceWith("maps.app.goo.gl", { all: true }, expect.any(Function));
    expect(transport).toHaveBeenCalledOnce();
  });
});
