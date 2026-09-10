"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { ListSkeleton } from "@/components/ui";

/**
 * Investments now live as a segment of Accounts. The route stays so that old
 * links, the installed app's shortcuts and anything already in a history stack
 * still land somewhere useful.
 */
export default function InvestmentsPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/accounts?tab=investments");
  }, [router]);

  return <ListSkeleton rows={4} />;
}
