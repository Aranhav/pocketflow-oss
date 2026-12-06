"use client";

import { Suspense, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

import { CALCULATORS, DISCLAIMER, slugForTool } from "@/lib/calculator-content";

/**
 * Links shared before each calculator had its own page look like
 * `/calculators?tool=loan`. Send them to the page that replaced them. Renders
 * nothing: the hub underneath is already what a crawler reads.
 */
function LegacyToolRedirect() {
  const router = useRouter();
  const tool = useSearchParams().get("tool");
  useEffect(() => {
    const slug = slugForTool(tool);
    if (slug) router.replace(`/calculators/${slug}`);
  }, [router, tool]);
  return null;
}

/**
 * The hub: a list of questions, each a real link to the page that answers it.
 *
 * A plain list says what each calculator is for in words, and being ordinary
 * links it can be crawled — every calculator has its own address.
 */
export function CalculatorHub() {
  return (
    <Stack spacing={1.5}>
      <Suspense fallback={null}>
        <LegacyToolRedirect />
      </Suspense>

      {/* An actual heading, not just the app bar's title: signed out the bar
          says "PocketFlow", and a crawler wants to be told what this page is. */}
      <Typography variant="h2" component="h1" sx={{ px: { xs: 1.5, sm: 0 } }}>
        Free Financial Calculators
      </Typography>

      <Typography
        component="p"
        variant="body2"
        color="text.secondary"
        sx={{ px: { xs: 1.5, sm: 0 } }}
      >
        Five calculators for the questions money usually raises: what a monthly SIP
        could grow into, what a fixed or recurring deposit matures at, what a loan
        costs each month in EMI, and how much to set aside to reach an amount by a
        date. Pick one to see the figures, the formula behind them and a worked
        example. Every figure is worked out on your device as you change the numbers
        — your numbers never leave it, and you do not need an account to use them.
      </Typography>

      <Card component="nav" aria-label="Calculators" sx={{ overflow: "hidden" }}>
        {CALCULATORS.map((c, i) => (
          <ListItemButton
            key={c.slug}
            component={Link}
            href={`/calculators/${c.slug}`}
            sx={{
              gap: 1.5,
              minHeight: 64,
              py: 1.25,
              borderTop: i === 0 ? "none" : "1px solid",
              borderColor: "divider",
            }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600 }} noWrap>{c.name}</Typography>
              <Typography variant="body2" color="text.secondary" noWrap>
                {c.blurb}
              </Typography>
            </Box>
            <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled" }} />
          </ListItemButton>
        ))}
      </Card>

      <Typography variant="caption" color="text.secondary" sx={{ px: { xs: 1.5, sm: 0 } }}>
        {DISCLAIMER}
      </Typography>
    </Stack>
  );
}
