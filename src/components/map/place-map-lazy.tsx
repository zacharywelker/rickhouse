"use client";

import dynamic from "next/dynamic";

/** The map is loaded only in the browser, and only on the pages that show one (MapLibre is large). */
export const PlaceMapLazy = dynamic(() => import("./place-map"), {
  ssr: false,
  loading: () => <div className="h-40 w-full border border-border bg-muted" aria-hidden="true" />,
});
