import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site-url";

/** Only the calculators are public; everything else sits behind sign-in. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/calculators`, changeFrequency: "monthly", priority: 1 }];
}
