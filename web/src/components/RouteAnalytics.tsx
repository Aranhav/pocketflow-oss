"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { updateInterest } from "@/lib/posthog";
import { recordPageview } from "@/lib/visitor-profile";

/**
 * Keeps the visitor's `interest` (calculators, app, home, auth) current as they move
 * between routes. posthog-js records the $pageview itself on history change; this only
 * updates the registered super property. Renders nothing.
 */
export function RouteAnalytics() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) updateInterest(recordPageview(pathname).interest);
  }, [pathname]);

  return null;
}
