"use client";

import { useMemo } from "react";
import NextLink from "next/link";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import ListItemButton from "@mui/material/ListItemButton";
import Typography from "@mui/material/Typography";

import { useApp } from "@/lib/app-context";
import { formatMoney, parseMoney } from "@/lib/money";
import type { CategorySlice } from "@/lib/types";
import { CategoryAvatar, EmptyState, Money, SectionHeader } from "./ui";
import { SLICE_FALLBACKS } from "./format";
import { PieChart } from "./charts";

/** Enough slices to be informative, few enough to stay readable on a phone. */
const MAX_SLICES = 7;

/**
 * A donut with the ranked list that explains it.
 *
 * Spend and income are the same question asked in opposite directions, so they
 * get the same shape: the total in the hole of the ring, and every category
 * beneath it as a row you can tap through to the transactions behind it. A
 * colour chip on its own would say which slice is which but not how much or
 * how big a share, which is the part people are actually reading.
 */
export function CategoryBreakdown({
  title,
  rows,
  totalLabel,
  emptyTitle,
  emptyDescription,
  hrefFor,
}: {
  title: string;
  rows: CategorySlice[];
  /** Sits inside the ring, above the total: "Total spent". */
  totalLabel: string;
  emptyTitle: string;
  emptyDescription?: string;
  /** Where a row leads; null id means the uncategorised bucket. */
  hrefFor: (categoryId: string | null) => string;
}) {
  const { settings } = useApp();
  const money = (units: number) =>
    formatMoney(units, { currency: settings.defaultCurrency, locale: settings.locale });

  // One colour per slice, resolved once, so the donut and the list beside it
  // cannot disagree about what "Groceries" looks like.
  const slices = useMemo(() => {
    const top = rows.slice(0, MAX_SLICES);
    const total = top.reduce((s, r) => s + parseMoney(r.amount), 0);
    return top.map((slice, i) => {
      const units = parseMoney(slice.amount);
      return {
        id: slice.categoryId ?? `other-${i}`,
        categoryId: slice.categoryId,
        value: units / 10000,
        units,
        share: total > 0 ? (units / total) * 100 : 0,
        label: slice.categoryName,
        color: slice.color ?? SLICE_FALLBACKS[i % SLICE_FALLBACKS.length],
      };
    });
  }, [rows]);

  const total = slices.reduce((s, r) => s + r.units, 0);

  return (
    <Card sx={{ height: "100%" }}>
      <CardContent sx={{ pb: 1, "&:last-child": { pb: 1 } }}>
        <SectionHeader title={title} />
        {slices.length === 0 ? (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          <>
            <Box sx={{ position: "relative" }}>
              <PieChart
                height={200}
                hideLegend
                series={[
                  {
                    data: slices,
                    innerRadius: 58,
                    paddingAngle: 2,
                    cornerRadius: 4,
                    highlightScope: { fade: "global", highlight: "item" },
                    valueFormatter: (v) => money(v.value * 10000),
                  },
                ]}
              />
              {/* A donut has a hole; the total is the obvious thing to put
                  in it. */}
              <Box
                sx={{
                  position: "absolute",
                  top: 78,
                  left: 0,
                  right: 0,
                  textAlign: "center",
                  pointerEvents: "none",
                }}
              >
                <Typography variant="caption" color="text.secondary">
                  {totalLabel}
                </Typography>
                <Box>
                  <Money value={total} bold sx={{ fontSize: "1.05rem" }} />
                </Box>
              </Box>
            </Box>

            <Box sx={{ mt: 1 }}>
              {slices.map((slice) => (
                <ListItemButton
                  key={slice.id}
                  component={NextLink}
                  href={hrefFor(slice.categoryId)}
                  sx={{
                    px: 0,
                    py: 0.75,
                    gap: 1.25,
                    minHeight: 44,
                    borderTop: "1px solid",
                    borderColor: "divider",
                  }}
                >
                  <CategoryAvatar color={slice.color} label={slice.label} size={26} />
                  <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: "0.875rem" }}>
                    {slice.label}
                  </Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    className="tabular"
                    sx={{ minWidth: 34, textAlign: "right" }}
                  >
                    {slice.share.toFixed(0)}%
                  </Typography>
                  <Money value={slice.units} bold sx={{ fontSize: "0.875rem" }} />
                </ListItemButton>
              ))}
            </Box>
          </>
        )}
      </CardContent>
    </Card>
  );
}
