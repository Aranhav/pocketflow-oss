"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Importing now lives inside Settings, alongside the export it belongs with.
 *
 * The route stays because it is precached by the service worker and may be
 * bookmarked; it forwards to the section that replaced it.
 */
export default function ImportPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/settings?section=import");
  }, [router]);

  return null;
}
