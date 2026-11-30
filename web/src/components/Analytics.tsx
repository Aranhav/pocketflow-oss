"use client";

/**
 * Optional page-view analytics (GA4). Off unless NEXT_PUBLIC_GA_MEASUREMENT_ID is
 * set at build time.
 *
 * Deliberately minimal for a finance app: page views only, no user id, IP anonymised,
 * nothing on the URL beyond the path (PocketFlow keeps ids in the path only for
 * edit screens, and never amounts). Honours Do Not Track and is off outside
 * production builds so local runs and e2e do not pollute the property.
 *
 * gtag.js (~75 KB, mostly unused on load) is fetched on the visitor's first
 * interaction, like PostHog (see lib/first-interaction.ts), so it stays off the
 * load path. The dataLayer stub and the config call run immediately: they are a
 * few bytes with no network, and everything they queue (including the initial
 * page_view) is replayed by gtag.js when it arrives.
 */
import Script from "next/script";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { onFirstInteraction } from "@/lib/first-interaction";

export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "";

function enabled(): boolean {
  if (!GA_MEASUREMENT_ID) return false;
  if (process.env.NODE_ENV !== "production") return false;
  if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") return false;
  return true;
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function Analytics() {
  const pathname = usePathname();
  const on = enabled();
  const [loadGtag, setLoadGtag] = useState(false);

  useEffect(() => {
    if (!on) return;
    return onFirstInteraction(() => setLoadGtag(true));
  }, [on]);

  // One page_view per client-side navigation; the initial load is sent by the
  // config call below with send_page_view left on.
  useEffect(() => {
    if (!on || !pathname || !window.gtag) return;
    window.gtag("event", "page_view", { page_path: pathname, page_location: window.location.href });
  }, [on, pathname]);

  if (!on) return null;

  return (
    <>
      <Script id="ga4-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_MEASUREMENT_ID}', { anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false });`}
      </Script>
      {loadGtag && (
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
      )}
    </>
  );
}
