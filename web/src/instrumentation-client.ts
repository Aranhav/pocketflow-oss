import { onFirstInteraction } from "@/lib/first-interaction";
import { syncInternalFlag } from "@/lib/internal-flag";
import { loadPostHog } from "@/lib/posthog";
import { initVisitorProfile } from "@/lib/visitor-profile";
import { initOutboundTracking } from "@/lib/outbound-tracking";

/**
 * Next runs this file in the browser before the app hydrates. posthog-js is not loaded
 * here: it waits for the visitor's first interaction, and events fired in the meantime are
 * queued (see lib/posthog.ts).
 */
// With no PostHog key (the default for self-hosters) analytics are fully off: nothing is
// stored in the browser and no listeners are attached.
if (process.env.NEXT_PUBLIC_POSTHOG_KEY) {
  syncInternalFlag();
  initVisitorProfile();
  initOutboundTracking();

  onFirstInteraction(() => {
    void loadPostHog();
  });
}
