"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Reports is now the bottom half of the dashboard.
 *
 * Two screens showed the same money two ways, and the one nobody opened held
 * the charts worth keeping. Those moved home; the route stays so old links,
 * a pinned tab and the precached service-worker entry all still resolve
 * somewhere real rather than at a 404.
 */
export default function ReportsPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/dashboard");
  }, [router]);

  return null;
}
