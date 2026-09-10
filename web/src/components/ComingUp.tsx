"use client";

import { useMemo } from "react";
import NextLink from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { useRecurring } from "@/hooks/queries";
import { parseMoney } from "@/lib/money";
import { dueLabel } from "./format";
import { Money, SectionHeader } from "./ui";

const WINDOW_DAYS = 7;

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * What the next week is going to take out of the account.
 *
 * A balance that looks healthy on the 3rd is a different number once rent and
 * the card bill are counted, so the rules that fall due inside a week sit on
 * the dashboard next to the money that is still there. Nothing due, nothing
 * shown — an empty "Coming up" card is just a row of wasted height.
 */
export function ComingUp() {
  const { data: rules = [] } = useRecurring();

  const due = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const horizon = new Date(today);
    horizon.setDate(horizon.getDate() + WINDOW_DAYS);
    const from = iso(today);
    const to = iso(horizon);

    return rules
      // Anything already overdue still needs paying, so it stays in the list.
      .filter((r) => !r.archivedAt && r.nextDueDate <= to)
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
      .slice(0, 6)
      .map((r) => ({
        ...r,
        overdue: r.nextDueDate < from,
      }));
  }, [rules]);

  if (due.length === 0) return null;

  return (
    <Card>
      <CardContent sx={{ pb: 1, "&:last-child": { pb: 1 } }}>
        <SectionHeader
          title="Coming up"
          action={
            <Button component={NextLink} href="/recurring" size="small">
              Manage
            </Button>
          }
        />
        <Stack>
          {due.map((r) => {
            const units = parseMoney(r.amount);
            // Amounts are stored unsigned; the kind is what makes it a loss.
            const signed = r.kind === "income" ? units : -units;
            const name = r.payee || r.categoryName || r.accountName;
            return (
              <Stack
                key={r.id}
                direction="row"
                spacing={1.5}
                sx={{
                  alignItems: "center",
                  minHeight: 44,
                  py: 0.75,
                  borderTop: "1px solid",
                  borderColor: "divider",
                }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: "0.9375rem", fontWeight: 500 }}>
                    {name}
                  </Typography>
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "0.75rem",
                      color: r.overdue ? "negative.main" : "text.secondary",
                    }}
                  >
                    {r.overdue ? "Overdue" : dueLabel(r.nextDueDate)} · {r.accountName}
                  </Typography>
                </Box>
                {r.kind === "transfer" ? (
                  <Money value={units} bold sx={{ fontSize: "0.9375rem" }} />
                ) : (
                  <Money value={signed} colored bold sx={{ fontSize: "0.9375rem" }} />
                )}
              </Stack>
            );
          })}
        </Stack>
      </CardContent>
    </Card>
  );
}
