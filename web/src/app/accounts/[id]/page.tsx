"use client";

import { use, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AddIcon from "@mui/icons-material/Add";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import PaymentsIcon from "@mui/icons-material/Payments";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";

import { useAccounts, useArchiveAccount, useTransactions } from "@/hooks/queries";
import { useApp } from "@/lib/app-context";
import { formatMoney, parseMoney } from "@/lib/money";
import { AccountDialog, ACCOUNT_KINDS } from "@/components/AccountDialog";
import { PayCardDialog } from "@/components/PayCardDialog";
import { TransactionDialog } from "@/components/TransactionDialog";
import { LedgerRow } from "@/components/LedgerRow";
import { LedgerTable } from "@/components/LedgerTable";
import { EmptyState, ListSkeleton, Money } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useNavigate } from "@/hooks/useNavigate";
import { useSetDefaultAccount } from "@/components/default-account";

export default function AccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const navigate = useNavigate();
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up("md"));
  const { settings } = useApp();
  const toast = useToast();
  const setDefaultAccount = useSetDefaultAccount();

  const { data: accounts = [], isLoading: loadingAccounts } = useAccounts(true);
  const account = accounts.find((a) => a.id === id);

  const { data, isLoading } = useTransactions({ accountId: id, limit: 200 });
  const items = data?.items ?? [];

  const [addOpen, setAddOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [menu, setMenu] = useState<null | HTMLElement>(null);

  const archive = useArchiveAccount();

  const money = (units: number) =>
    formatMoney(units, { currency: account?.currency ?? settings.defaultCurrency, locale: settings.locale });

  // Grouped by day for the phone list; the table handles its own layout.
  const days = useMemo(() => {
    const map = new Map<string, typeof items>();
    for (const t of items) {
      const list = map.get(t.occurredOn) ?? [];
      list.push(t);
      map.set(t.occurredOn, list);
    }
    return [...map.entries()];
  }, [items]);

  if (loadingAccounts && !account) return <ListSkeleton rows={4} />;
  if (!account) {
    return <EmptyState title="Account not found" description="It may have been deleted." />;
  }

  /** "14 Sep" -- short enough for a caption that names three dates. */
  const day = (date: string) =>
    new Date(`${date}T00:00:00`).toLocaleDateString(settings.locale, {
      day: "numeric",
      month: "short",
    });

  const isCard = account.kind === "credit_card";
  const isDefault = settings.defaultAccountId === account.id;
  const balance = parseMoney(account.currentBalance);
  const payable = parseMoney(account.billed);

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: "center", gap: 0.5 }}>
        <IconButton onClick={() => navigate("/accounts")} aria-label="Back to accounts">
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h2" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {account.name}
        </Typography>
        <IconButton onClick={(e) => setMenu(e.currentTarget)} aria-label="Account options">
          <MoreVertIcon />
        </IconButton>
      </Stack>

      <Card>
        <CardContent>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1, flexWrap: "wrap" }}>
            <Chip
              size="small"
              label={ACCOUNT_KINDS.find((k) => k.value === account.kind)?.label ?? account.kind}
            />
            {account.currency !== settings.defaultCurrency && (
              <Chip size="small" variant="outlined" label={account.currency} />
            )}
            {isDefault && <Chip size="small" color="primary" variant="outlined" label="Default" />}
            {account.archivedAt && <Chip size="small" color="warning" label="Closed" />}
          </Stack>

          {isCard ? (
            <Stack direction="row" spacing={3} sx={{ flexWrap: "wrap" }}>
              <Box>
                <Typography variant="caption" color="text.secondary">Payable now</Typography>
                <Box>
                  <Money
                    value={payable}
                    bold
                    sx={{ fontSize: "1.6rem", color: payable > 0 ? "negative.main" : undefined }}
                  />
                </Box>
                {account.dueDate && payable > 0 && (
                  <Typography variant="caption" color="text.secondary">
                    by {new Date(`${account.dueDate}T00:00:00`).toLocaleDateString(undefined, {
                      day: "numeric", month: "short",
                    })}
                  </Typography>
                )}
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Outstanding</Typography>
                <Box><Money value={-balance} bold sx={{ fontSize: "1.6rem" }} /></Box>
                {account.creditLimit && (
                  <Typography variant="caption" color="text.secondary">
                    of {money(parseMoney(account.creditLimit))} limit
                  </Typography>
                )}
              </Box>
              {/* Which days the bill actually covers. The statement day opens
                  the next cycle, so "to the 14th" is the honest way to say a
                  statement dated the 15th. */}
              {account.cycleStart && account.cycleEnd && account.statementDate && (
                <Box sx={{ width: "100%" }}>
                  <Typography variant="caption" color="text.secondary">
                    Billed {day(account.cycleStart)} – {day(account.cycleEnd)} · unbilled from{" "}
                    {day(account.statementDate)}
                  </Typography>
                </Box>
              )}
            </Stack>
          ) : (
            <Box>
              <Typography variant="caption" color="text.secondary">Balance</Typography>
              <Box>
                <Money value={balance} bold colored={balance < 0} sx={{ fontSize: "1.9rem" }} />
              </Box>
            </Box>
          )}

          <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 2, flexWrap: "wrap" }}>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAddOpen(true)}>
              Add
            </Button>
            <Button variant="outlined" startIcon={<SwapHorizIcon />} onClick={() => setTransferOpen(true)}>
              Transfer
            </Button>
            {isCard && (
              <Button
                variant="outlined"
                color="primary"
                startIcon={<PaymentsIcon />}
                onClick={() => setPayOpen(true)}
                disabled={-balance <= 0}
              >
                Pay bill
              </Button>
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card sx={{ overflow: "hidden" }}>
        <CardContent sx={{ pb: 1 }}>
          <Typography variant="h3">
            Activity
            <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
              {data?.total ?? 0} entries
            </Typography>
          </Typography>
        </CardContent>
        <Divider />

        {isLoading ? (
          <ListSkeleton rows={8} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Nothing here yet"
            description="Transactions on this account will appear here."
          />
        ) : desktop ? (
          <Box sx={{ overflowX: "auto" }}>
            <LedgerTable transactions={items} />
          </Box>
        ) : (
          days.map(([day, rows]) => (
            <Box key={day}>
              <Box
                sx={{
                  px: 2,
                  py: 0.75,
                  bgcolor: "action.hover",
                  borderBottom: "1px solid",
                  borderColor: "divider",
                }}
              >
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                  {new Date(`${day}T00:00:00`).toLocaleDateString(undefined, {
                    weekday: "short", day: "numeric", month: "short", year: "numeric",
                  })}
                </Typography>
              </Box>
              {rows.map((t) => <LedgerRow key={t.id} transaction={t} />)}
            </Box>
          ))
        )}
      </Card>

      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => { setMenu(null); setEditOpen(true); }}>Edit account</MenuItem>
        <MenuItem
          disabled={isDefault || !!account.archivedAt}
          onClick={async () => {
            setMenu(null);
            try {
              await setDefaultAccount(account.id);
              toast.show(`New entries start on ${account.name}`, "success");
            } catch (e) {
              toast.show((e as Error).message, "error");
            }
          }}
        >
          {isDefault ? "Already the default" : "Make default"}
        </MenuItem>
        {!account.archivedAt && (
          <MenuItem
            onClick={async () => {
              setMenu(null);
              try {
                await archive.mutateAsync(account.id);
                toast.show("Account closed", "success");
                navigate("/accounts");
              } catch (e) {
                toast.show((e as Error).message, "error");
              }
            }}
          >
            Close account
          </MenuItem>
        )}
      </Menu>

      <TransactionDialog open={addOpen} onClose={() => setAddOpen(false)} />
      <TransactionDialog
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        initialKind="transfer"
      />
      {isCard && (
        <PayCardDialog card={account} open={payOpen} onClose={() => setPayOpen(false)} />
      )}
      <AccountDialog open={editOpen} onClose={() => setEditOpen(false)} existing={account} />
    </Stack>
  );
}
