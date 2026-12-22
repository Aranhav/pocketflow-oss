import type { Metadata } from "next";

import { HomePage } from "@/components/home/HomePage";
import { jsonLdString } from "@/lib/calculator-jsonld";
import { HOME_DESCRIPTION, HOME_TITLE } from "@/lib/home-content";
import { homeJsonLd } from "@/lib/home-jsonld";
import { SITE_URL } from "@/lib/site-url";
import { zoomableViewport } from "@/lib/zoomable-viewport";

/**
 * The public homepage, prerendered. A signed-in visitor never sees it: AuthGate
 * hides it before paint and sends them to their start screen (Activity, at
 * /transactions, by default).
 *
 * `absolute` because the root layout appends " · PocketFlow" to every title.
 * The share image comes from opengraph-image.tsx / twitter-image.tsx beside this.
 */
export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  // Opts back in: the root layout makes every route noindex by default.
  robots: { index: true, follow: true },
  alternates: { canonical: `${SITE_URL}/` },
  openGraph: {
    type: "website",
    siteName: "PocketFlow",
    url: `${SITE_URL}/`,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
  },
};

// Readable signed out, so it may be pinch-zoomed (the signed-in app may not).
export const viewport = zoomableViewport;

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(homeJsonLd()) }}
      />
      <HomePage />
    </>
  );
}
