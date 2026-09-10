"use client";

import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Sparkline } from "./Sparkline";
import { useTheme } from "@mui/material/styles";

import { parseMoney } from "@/lib/money";
import type { BalancePoint } from "@/lib/types";
import { Money } from "./ui";

/**
 * Net worth is the number people actually open the app for, so it gets the
 * headline treatment — and, more usefully, the two figures behind it. "You are
 * worth −₹82,000" means little on its own; "₹14k in the bank against ₹96k on
 * cards" is the thing worth knowing.
 */
export function NetWorthCard({
  netWorth,
  assets,
  liabilities,
  trend,
  loading,
}: {
  netWorth?: string;
  assets?: string;
  liabilities?: string;
  trend?: BalancePoint[];
  loading?: boolean;
}) {
  const theme = useTheme();
  const points = (trend ?? []).map((p) => parseMoney(p.balance) / 10000);
  const negative = parseMoney(netWorth) < 0;
  const line = negative ? theme.palette.error.main : theme.palette.success.main;

  return (
    <Card>
      <CardContent sx={{ pb: "16px !important" }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={2}
          sx={{ alignItems: { sm: "center" } }}
        >
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Net worth
            </Typography>
            <Box sx={{ mt: 0.25 }}>
              {loading ? (
                <Skeleton width={200} height={44} />
              ) : (
                <Money
                  value={netWorth}
                  bold
                  colored
                  sx={{ fontSize: { xs: "1.9rem", sm: "2.25rem" }, lineHeight: 1.15 }}
                />
              )}
            </Box>

            {/* On a phone the trend belongs under the number it describes and
                across the full width. Squeezed into a column beside it, it was
                a thin detached line saying nothing. */}
            {points.length > 1 && (
              <Box sx={{ display: { xs: "block", sm: "none" }, mt: 1 }}>
                <Sparkline data={points} color={line} height={56} />
                <Typography variant="caption" color="text.secondary">
                  Last 90 days
                </Typography>
              </Box>
            )}

            <Stack direction="row" spacing={2.5} sx={{ mt: 1, flexWrap: "wrap" }}>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  You have
                </Typography>
                <Box><Money value={assets} variant="subtitle2" bold /></Box>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  You owe
                </Typography>
                <Box>
                  <Money
                    value={liabilities}
                    variant="subtitle2"
                    bold
                    // Debt is only alarming when there is some.
                    colored={parseMoney(liabilities) > 0}
                    sx={{
                      color: parseMoney(liabilities) > 0 ? "negative.main" : undefined,
                    }}
                  />
                </Box>
              </Box>
            </Stack>
          </Box>

          {points.length > 1 && (
            <Box sx={{ display: { xs: "none", sm: "block" }, width: 220, height: 64 }}>
              <Sparkline data={points} color={line} height={64} />
              <Typography variant="caption" color="text.secondary">
                Last 90 days
              </Typography>
            </Box>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
