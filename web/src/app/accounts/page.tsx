"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";

import { ListSkeleton } from "@/components/ui";
import { AccountsPanel } from "./AccountsPanel";
import { InvestmentsPanel } from "./InvestmentsPanel";

/**
 * Balances and holdings, one tap apart.
 *
 * The segment lives in the URL rather than in state so it can be linked,
 * bookmarked and returned to by the back button — and so /investments has
 * somewhere to send anyone who kept the old address.
 */
function AccountsTabs() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get("tab") === "investments" ? "investments" : "accounts";

  return (
    <Box>
      <Box sx={{ borderBottom: "1px solid", borderColor: "divider", mb: 1.5 }}>
        <Tabs
          value={tab}
          onChange={(_, value) =>
            router.replace(
              value === "investments" ? "/accounts?tab=investments" : "/accounts",
              { scroll: false },
            )
          }
          variant="fullWidth"
        >
          <Tab value="accounts" label="Accounts" sx={{ minHeight: 48 }} />
          <Tab value="investments" label="Investments" sx={{ minHeight: 48 }} />
        </Tabs>
      </Box>

      {/* Mounted one at a time: the hidden half should not be running its own
          queries, and each panel claims the shell's + as it appears. */}
      {tab === "investments" ? <InvestmentsPanel /> : <AccountsPanel />}
    </Box>
  );
}

export default function AccountsPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <AccountsTabs />
    </Suspense>
  );
}
