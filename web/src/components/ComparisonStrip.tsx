"use client";

import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import Divider from "@mui/material/Divider";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { Money } from "./ui";

export interface ComparisonFigure {
  label: string;
  value?: string | number;
  tone?: "neutral" | "positive" | "negative" | "auto";
  /** How it moved, as an absolute amount — "+₹9,400", never "1888%". */
  change?: string;
  /** Whether that movement is a good thing, which is not the same as "up". */
  changeIsGood?: boolean;
}

/**
 * Three figures across one line, each with how it moved since the last period.
 *
 * The dashboard used to spend three tall cards on this, which pushed everything
 * worth reading below the fold on a phone. The comparison is stated as money
 * because that is the question ("how much more did I spend?"); a percentage is
 * only added by the caller when the base is large enough for one to mean
 * anything.
 */
export function ComparisonStrip({
  items,
  footer,
  loading,
}: {
  items: ComparisonFigure[];
  /** Says once what everything is compared against, e.g. "vs last month". */
  footer?: string;
  loading?: boolean;
}) {
  const showFooter = !loading && !!footer && items.some((i) => i.change);

  return (
    // overflow:hidden so an unusually long amount clips at the card edge
    // rather than pushing the whole page sideways on a phone.
    <Card sx={{ overflow: "hidden" }}>
      <Stack direction="row" divider={<Divider orientation="vertical" flexItem />} sx={{ py: 1.25 }}>
        {items.map((item) => (
          <Box key={item.label} sx={{ flex: 1, minWidth: 0, px: 0.75, textAlign: "center" }}>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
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
            {!loading && item.change && (
              <Typography
                variant="caption"
                className="tabular"
                sx={{
                  display: "block",
                  fontSize: "0.68rem",
                  lineHeight: 1.35,
                  fontWeight: 600,
                  color: item.changeIsGood ? "positive.main" : "negative.main",
                }}
              >
                {item.change}
              </Typography>
            )}
          </Box>
        ))}
      </Stack>
      {showFooter && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: "block", textAlign: "center", pb: 1, mt: -0.5 }}
        >
          {footer}
        </Typography>
      )}
    </Card>
  );
}
