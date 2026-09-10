"use client";

import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";

import { parseMoney } from "@/lib/money";
import { Money } from "./ui";

/**
 * A figure with how it compares to the same span a period ago.
 *
 * `higherIsBetter` matters: earning more is good, spending more is not, and
 * colouring both green would be actively misleading.
 */
export function DeltaTile({
  label,
  value,
  previous,
  higherIsBetter,
  loading,
  hint,
}: {
  label: string;
  value?: string;
  previous?: string;
  higherIsBetter: boolean;
  loading?: boolean;
  hint?: string;
}) {
  const now = parseMoney(value);
  const before = parseMoney(previous);
  // A change from nothing is not a percentage, it is just "new" -- and a change
  // from almost nothing gives "1888%", which is technically true and useless.
  const pct =
    before > 0 && before >= Math.abs(now) * 0.1 ? ((now - before) / before) * 100 : null;
  const up = now > before;
  const good = higherIsBetter ? up : !up;

  return (
    <Card sx={{ height: "100%", minWidth: 0 }}>
      <CardContent sx={{ py: 1.75, px: { xs: 1.5, sm: 2.25 }, "&:last-child": { pb: 1.75 } }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        <Box sx={{ mt: 0.25, minWidth: 0 }}>
          {loading ? (
            <Skeleton width="70%" height={30} />
          ) : (
            <Money
              value={value}
              bold
              sx={{ fontSize: { xs: "1.05rem", sm: "1.25rem", md: "1.375rem" } }}
            />
          )}
        </Box>
        {!loading && pct !== null && Math.abs(pct) >= 0.5 && (
          <Stack direction="row" spacing={0.25} sx={{ alignItems: "center", mt: 0.25 }}>
            {up ? (
              <ArrowUpwardIcon sx={{ fontSize: 14, color: good ? "positive.main" : "negative.main" }} />
            ) : (
              <ArrowDownwardIcon sx={{ fontSize: 14, color: good ? "positive.main" : "negative.main" }} />
            )}
            <Typography
              variant="caption"
              sx={{ color: good ? "positive.main" : "negative.main", fontWeight: 600 }}
            >
              {Math.abs(pct).toFixed(0)}%
            </Typography>
            <Typography variant="caption" color="text.secondary">
              vs last period
            </Typography>
          </Stack>
        )}
        {!loading && pct === null && hint && (
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}
