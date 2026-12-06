import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Inter (OFL), the same face as the iOS app (DESIGN.md §2). One variable file per
// script; the browser fetches latin-ext only when a page has such a character
// (Rémy, pálinka), via unicode-range.
const inter = localFont({
  src: [{ path: "../fonts/inter/Inter-latin.woff2", weight: "400 700", style: "normal" }],
  variable: "--font-inter",
  display: "swap",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

const interExt = localFont({
  src: [{ path: "../fonts/inter/Inter-latin-ext.woff2", weight: "400 700", style: "normal" }],
  variable: "--font-inter-ext",
  display: "swap",
  preload: false,
  // No generated fallback: it has no unicode-range, so it would catch every character
  // and starve the main Inter face. The stack is ext first, then Inter and its fallback.
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
});

// The one serif, for the wordmark and every headline: Source Serif 4 SemiBold at
// optical size 36 (DESIGN.md §2, §10), latin subset. Only SemiBold is shipped, so
// any serif text renders at 600, as on iOS.
const serif = localFont({
  src: [{ path: "../fonts/inter/SourceSerif4-SemiBold.woff2", weight: "600", style: "normal" }],
  variable: "--font-serif-face",
  adjustFontFallback: "Times New Roman",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Rickhouse", template: "%s · Rickhouse" },
  description: "A bottle tracker for the crazy home enthusiast of whiskey, rum, and spirits of all types.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  // Both, so the browser chrome matches whichever theme is actually showing.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFF8E7" },
    { media: "(prefers-color-scheme: dark)", color: "#181713" },
  ],
  width: "device-width",
  initialScale: 1,
  // The phone is a primary target: let content run under the notch.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${interExt.variable} ${serif.variable}`}>
      <head>
        {/*
         * Stamps data-theme before first paint. Without this a stored "light"
         * flashes the dark default while React hydrates, which is the one
         * thing a theme toggle must never do.
         */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
