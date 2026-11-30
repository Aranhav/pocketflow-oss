import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site-url";

/** The signed-in app routes: nothing there is worth indexing. */
const APP_ROUTES = [
  "/dashboard",
  "/accounts",
  "/transactions",
  "/budgets",
  "/categories",
  "/household",
  "/import",
  "/investments",
  "/recurring",
  "/reports",
  "/settings",
  "/offline",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/", "/calculators"], disallow: APP_ROUTES }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
