import { createServer } from "node:http";

/** A 1x1 transparent PNG, served for every map tile. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** The cities the stub knows; anything else is "not found". */
const CITIES: Record<string, [string, string]> = {
  louisville: ["38.2527", "-85.7585"],
  lexington: ["38.0406", "-84.5037"],
  bardstown: ["37.8092", "-85.4669"],
  frankfort: ["38.2009", "-84.8733"],
};

/**
 * A stand-in for Nominatim and the tile server, so no spec sends a request off the machine. The app under test is started with
 * GEOCODER_URL=http://127.0.0.1:<port> and MAP_TILE_URL=http://127.0.0.1:<port>/tiles/{z}/{x}/{y}.png (see the scratch env script).
 * `searches` is the city of every lookup, in order; `tiles` counts tile requests.
 */
export async function startStubGeo(port: number, options: { reverse?: (url: URL) => unknown | Promise<unknown> } = {}) {
  const searches: string[] = [];
  const state = { tiles: 0 };
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
    // The specs add a header to every request (a per-page client address), so the browser's tile fetch is preflighted.
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "*");
    response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    if (request.method === "OPTIONS") {
      response.statusCode = 204;
      response.end();
      return;
    }
    if (url.pathname === "/search") {
      const city = (url.searchParams.get("city") ?? "").toLowerCase();
      searches.push(url.searchParams.get("city") ?? "");
      const hit = CITIES[city];
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(hit ? [{ lat: hit[0], lon: hit[1] }] : []));
      return;
    }
    if (url.pathname === "/reverse" && options.reverse) {
      const reverse = options.reverse;
      void Promise.resolve().then(() => reverse(url)).then((result) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify(result));
      }, () => {
        response.statusCode = 500;
        response.end();
      });
      return;
    }
    if (url.pathname.startsWith("/tiles/")) {
      state.tiles += 1;
      response.setHeader("Content-Type", "image/png");
      response.end(PNG);
      return;
    }
    response.statusCode = 404;
    response.end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    searches,
    get tiles() {
      return state.tiles;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
