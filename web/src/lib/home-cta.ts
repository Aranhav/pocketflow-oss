import { captureEvent } from "@/lib/posthog";

/** Internal homepage links that lead into the product. */
export type HomeCta = "sign_up" | "sign_in" | "calculators";

/**
 * Reports a click on a homepage call to action. Fire-and-forget: captureEvent queues until
 * PostHog loads and never throws, so it cannot block or break the navigation. Outbound links
 * (GitHub, kaiross.in) are not reported here; the outbound listener already covers them.
 */
export function trackHomeCta(cta: HomeCta, location: string): void {
  captureEvent("home_cta_clicked", { cta, location });
}
