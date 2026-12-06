import type { MetadataRoute } from "next";

import { CALCULATOR_SLUGS } from "@/lib/calculator-content";
import { SITE_URL } from "@/lib/site-url";

/** The homepage and the calculators (the hub and one page each) are public; everything else sits behind sign-in. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: "monthly", priority: 1 },
    { url: `${SITE_URL}/calculators`, changeFrequency: "monthly", priority: 1 },
    ...CALCULATOR_SLUGS.map((slug) => ({
      url: `${SITE_URL}/calculators/${slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
  ];
}
