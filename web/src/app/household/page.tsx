"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * The household screen now lives inside Settings.
 *
 * The route stays because it is precached by the service worker, linked to
 * from the app's own copy, and possibly bookmarked — it simply forwards to the
 * section that replaced it. `replace`, so the back gesture does not bounce
 * straight back here.
 */
export default function HouseholdPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/settings?section=household");
  }, [router]);

  return null;
}
