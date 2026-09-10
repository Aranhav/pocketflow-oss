"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Grid from "@mui/material/Grid";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import ListItemButton from "@mui/material/ListItemButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";

import { useArchiveInvestment, useInvestments } from "@/hooks/queries";
import { useApp } from "@/lib/app-context";
import { formatMoney, parseMoney } from "@/lib/money";
import type { Investment } from "@/lib/types";
import { InvestmentDialog, INVESTMENT_KINDS } from "@/components/InvestmentDialog";
import { EmptyState, ListSkeleton, Money, StatTile } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { registerPrimaryAction } from "@/components/fab-store";

function maturityLabel(days: number | null): string | null {
  if (days === null) return null;
  if (days < 0) return "Matured";
  if (days === 0) return "Matures today";
  if (days < 60) return `${days} days to go`;
  if (days < 730) return `${Math.round(days / 30)} months to go`;
  return `${(days / 365).toFixed(1)} years to go`;
}

/**
 * Holdings, as the second half of Accounts.
 *
 * An FD or a SIP is an account you cannot spend from; filing it under its own
 * top-level destination meant net worth lived in two places you had to
 * remember to visit. Here it is one segment away from the balances it belongs
 * beside.
 */
export function InvestmentsPanel() {
  const { data, isLoading } = useInvestments();
  const archive = useArchiveInvestment();
  const toast = useToast();
  const { settings } = useApp();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Investment | null>(null);
  const [menu, setMenu] = useState<{ el: HTMLElement; item: Investment } | null>(null);

  useEffect(
    () =>
      registerPrimaryAction({
        label: "Add investment",
        run: () => {
          setEditing(null);
          setDialogOpen(true);
        },
      }),
    [],
  );

  const items = data?.items ?? [];
  const summary = data?.summary;
  const gainPositive = summary ? parseMoney(summary.gain) >= 0 : true;

  return (
    <Stack spacing={2}>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 6, sm: 4 }}>
          <StatTile label="Invested" value={summary?.invested} loading={isLoading} />
        </Grid>
        <Grid size={{ xs: 6, sm: 4 }}>
          <StatTile label="Worth now" value={summary?.currentValue} loading={isLoading} />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <StatTile
            label="Gain"
            value={summary?.gain}
            tone={gainPositive ? "positive" : "negative"}
            hint={summary?.gainPercent ? `${summary.gainPercent}% overall` : undefined}
            loading={isLoading}
          />
        </Grid>
      </Grid>

      {summary && summary.unconverted.length > 0 && (
        <Alert severity="warning">
          {summary.unconverted.join(", ")} could not be converted to{" "}
          {summary.baseCurrency}, so those holdings are shown individually but left
          out of the totals above.
        </Alert>
      )}

      {/* The floating + covers this on a phone. */}
      <Stack direction="row" sx={{ justifyContent: "flex-end", display: { xs: "none", sm: "flex" } }}>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          Add investment
        </Button>
      </Stack>

      <Card>
        {isLoading ? (
          <ListSkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<TrendingUpIcon />}
            title="Nothing tracked yet"
            description="Add an FD, SIP, or any holding and PocketFlow projects what it is worth today and at maturity."
            action={
              <Button variant="contained" onClick={() => setDialogOpen(true)}>
                Add investment
              </Button>
            }
          />
        ) : (
          items.map((item) => {
            const invested = parseMoney(item.invested);
            const current = parseMoney(item.currentValue);
            const gain = parseMoney(item.gain);
            const maturity = item.maturityValue ? parseMoney(item.maturityValue) : null;
            // How far along the journey from invested to maturity value.
            const progress =
              maturity && maturity > invested
                ? Math.min(100, Math.max(0, ((current - invested) / (maturity - invested)) * 100))
                : null;
            const kindLabel =
              INVESTMENT_KINDS.find((k) => k.value === item.kind)?.label ?? item.kind;

            return (
              <Box key={item.id}>
                <ListItemButton
                  onClick={() => {
                    setEditing(item);
                    setDialogOpen(true);
                  }}
                  sx={{ display: "block", px: 2, py: 1.75 }}
                >
                  <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
                    <Stack sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                        <Typography noWrap sx={{ fontWeight: 600 }}>
                          {item.name}
                        </Typography>
                        <Chip size="small" label={kindLabel} variant="outlined" />
                        {item.currency !== settings.defaultCurrency && (
                          <Chip size="small" label={item.currency} />
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {[
                          Number(item.ratePercent) > 0 && !item.isManualValue
                            ? `${Number(item.ratePercent)}% a year`
                            : null,
                          item.accountName,
                          maturityLabel(item.daysToMaturity),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Typography>
                    </Stack>

                    <Stack sx={{ alignItems: "flex-end" }}>
                      <Money value={current} bold />
                      <Money value={gain} colored signed variant="caption" />
                    </Stack>

                    <IconButton
                      edge="end"
                      aria-label={`Options for ${item.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenu({ el: e.currentTarget, item });
                      }}
                    >
                      <MoreVertIcon />
                    </IconButton>
                  </Stack>

                  {progress !== null && (
                    <Box sx={{ mt: 1.25 }}>
                      <LinearProgress
                        variant="determinate"
                        value={progress}
                        sx={{ height: 6, borderRadius: 3 }}
                      />
                      <Stack direction="row" sx={{ justifyContent: "space-between", mt: 0.5 }}>
                        <Typography variant="caption" color="text.secondary">
                          Invested{" "}
                          {formatMoney(invested, {
                            currency: item.currency,
                            locale: settings.locale,
                          })}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          At maturity{" "}
                          {formatMoney(maturity, {
                            currency: item.currency,
                            locale: settings.locale,
                          })}
                        </Typography>
                      </Stack>
                    </Box>
                  )}

                  {item.annualisedPercent && (
                    <Typography variant="caption" color="text.secondary">
                      {Number(item.annualisedPercent)}% a year so far
                    </Typography>
                  )}
                </ListItemButton>
                <Divider />
              </Box>
            );
          })
        )}
      </Card>

      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem
          onClick={() => {
            setEditing(menu!.item);
            setMenu(null);
            setDialogOpen(true);
          }}
        >
          Edit
        </MenuItem>
        <MenuItem
          onClick={async () => {
            const id = menu!.item.id;
            setMenu(null);
            try {
              await archive.mutateAsync(id);
              toast.show("Investment removed", "success");
            } catch (e) {
              toast.show((e as Error).message, "error");
            }
          }}
        >
          Remove
        </MenuItem>
      </Menu>

      <InvestmentDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        existing={editing}
      />
    </Stack>
  );
}
