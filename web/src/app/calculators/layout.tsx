import type { Metadata } from "next";

import { HUB_DESCRIPTION as DESCRIPTION } from "@/lib/calculator-content";
import { SITE_URL } from "@/lib/site-url";
import { zoomableViewport } from "@/lib/zoomable-viewport";

/**
 * The one part of the app that is worth finding from a search engine.
 *
 * The calculators need no account and no data — they are pure arithmetic on
 * numbers typed into the page — so they are readable signed out, and this
 * gives that page a title and a description of its own rather than the app's.
 * `absolute` because the root layout appends " · PocketFlow" to everything,
 * and this title already ends in the product name.
 */
export const metadata: Metadata = {
  title: { absolute: "SIP, FD, RD, EMI & Goal Calculators — PocketFlow" },
  description: DESCRIPTION,
  // Opts back in: the root layout makes every route noindex by default.
  robots: { index: true, follow: true },
  alternates: { canonical: `${SITE_URL}/calculators` },
  openGraph: {
    type: "website",
    siteName: "PocketFlow",
    url: `${SITE_URL}/calculators`,
    title: "SIP, FD, RD, EMI & Goal Calculators — PocketFlow",
    description: DESCRIPTION,
    images: ["/opengraph-image"],
  },
};

// Readable signed out, so it may be pinch-zoomed (the signed-in app may not).
export const viewport = zoomableViewport;

export default function CalculatorsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
