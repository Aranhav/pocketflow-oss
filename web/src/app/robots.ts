import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    // No Disallow for the signed-in app routes: they are noindex via page
    // metadata, and a crawler blocked here would never see that and could still
    // index a linked URL as a bare entry.
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
