"use client";

import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import Divider from "@mui/material/Divider";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { Money } from "./ui";

export interface StripItem {
  label: string;
  value?: string | number;
  tone?: "neutral" | "positive" | "negative" | "auto";
}

/**
 * Three figures across one line, the way a ledger app states its totals.
 *
 * Replaces a row of separate cards: at a glance you want the numbers next to
 * each other, not three boxes competing for attention.
 */
export function SummaryStrip({
  items,
  loading,
}: {
  items: StripItem[];
  loading?: boolean;
}) {
  return (
    <Card>
      <Stack
        direction="row"
        divider={<Divider orientation="vertical" flexItem />}
        sx={{ py: 1.25 }}
      >
        {items.map((item) => (
          <Box key={item.label} sx={{ flex: 1, minWidth: 0, px: 1, textAlign: "center" }}>
            <Typography variant="caption" color="text.secondary" noWrap>
              {item.label}
            </Typography>
            <Box sx={{ mt: 0.25 }}>
              {loading ? (
                <Skeleton width="70%" sx={{ mx: "auto" }} />
              ) : (
                <Money
                  value={item.value}
                  bold
                  colored={item.tone === "auto"}
                  sx={{
                    fontSize: { xs: "0.95rem", sm: "1.1rem" },
                    color:
                      item.tone === "positive"
                        ? "positive.main"
                        : item.tone === "negative"
                          ? "negative.main"
                          : undefined,
                  }}
                />
              )}
            </Box>
          </Box>
        ))}
      </Stack>
    </Card>
  );
}
