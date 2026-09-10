"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import RefreshIcon from "@mui/icons-material/Refresh";

import { useApp } from "@/lib/app-context";
import { useAccounts, useFxRates, useRefreshFxRates } from "@/hooks/queries";
import { SectionHeader } from "./ui";
import { useToast } from "./Toast";

export function CurrencyPanel() {
  const { mode, settings } = useApp();
  const { data: rates } = useFxRates();
  const { data: accounts = [] } = useAccounts(true);
  const refresh = useRefreshFxRates();
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);

  // Only rates that actually matter to this user are worth showing.
  const inUse = [...new Set(accounts.map((a) => a.currency))].filter(
    (c) => c !== settings.defaultCurrency,
  );
  const shown = (rates?.rates ?? []).filter((r) => inUse.includes(r.currency));

  return (
    <Card>
      <CardContent>
        <SectionHeader
          title="Exchange rates"
          action={
            mode === "cloud" && (
              <Button
                size="small"
                startIcon={<RefreshIcon />}
                disabled={refresh.isPending}
                onClick={async () => {
                  try {
                    const r = await refresh.mutateAsync();
                    toast.show(`Updated ${r.updated} rates`, "success");
                  } catch (e) {
                    toast.show((e as Error).message, "error");
                  }
                }}
              >
                Refresh
              </Button>
            )
          }
        />

        {mode === "local" ? (
          <Typography variant="body2" color="text.secondary">
            Device mode has no connection to a rate service, so only accounts already
            in {settings.defaultCurrency} are included in your totals.
          </Typography>
        ) : (
          <>
            <Typography variant="body2" color="text.secondary">
              Amounts are converted using the rate on the day of each transaction, so
              past months do not change when today&apos;s rate moves.
              {rates?.asOf && ` Last updated ${rates.asOf}.`}
            </Typography>

            {inUse.length === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                All your accounts are in {settings.defaultCurrency}, so nothing needs
                converting.
              </Typography>
            ) : (
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mt: 1.5 }}>
                {shown.map((r) => (
                  <Chip
                    key={r.currency}
                    label={`1 ${settings.defaultCurrency} = ${Number(r.rate).toFixed(4)} ${r.currency}`}
                    variant="outlined"
                    size="small"
                  />
                ))}
              </Stack>
            )}

            <Button size="small" sx={{ mt: 1 }} onClick={() => setExpanded((v) => !v)}>
              {expanded ? "Hide" : "Show"} all {rates?.rates.length ?? 0} rates
            </Button>
            <Collapse in={expanded}>
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: "wrap", mt: 1 }}>
                {(rates?.rates ?? []).map((r) => (
                  <Chip
                    key={r.currency}
                    size="small"
                    label={`${r.currency} ${Number(r.rate).toFixed(4)}`}
                  />
                ))}
              </Stack>
            </Collapse>
          </>
        )}
      </CardContent>
    </Card>
  );
}
