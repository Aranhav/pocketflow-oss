"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import InputAdornment from "@mui/material/InputAdornment";
import ListItemButton from "@mui/material/ListItemButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

import { useApp } from "@/lib/app-context";
import { currencySymbol, formatMoney, parseMoney } from "@/lib/money";
import type { Account, AccountKind } from "@/lib/types";
import type { BalanceChange } from "@/lib/repo";
import { useCreateAccount, useUpdateAccount } from "@/hooks/queries";
import { useToast } from "./Toast";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";

const CURRENCIES = [
  "INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "SGD", "JPY", "CNY", "CHF",
  "HKD", "NZD", "ZAR", "SAR", "MYR", "THB", "IDR", "PHP", "VND", "KRW", "BRL",
  "MXN", "SEK", "NOK", "DKK", "PLN", "TRY", "LKR", "NPR", "BDT", "PKR", "QAR",
  "KWD", "OMR", "BHD", "RUB", "EGP", "NGN", "KES", "ILS", "CZK", "HUF", "RON",
];

export const ACCOUNT_KINDS: { value: AccountKind; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "wallet", label: "Wallet / prepaid" },
  { value: "bank", label: "Bank account" },
  { value: "bank_savings", label: "Savings" },
  { value: "bank_checking", label: "Current / checking" },
  { value: "credit_card", label: "Credit card" },
  { value: "investment", label: "Investment" },
  { value: "loan", label: "Loan" },
];

export function AccountDialog({
  open,
  onClose,
  existing,
}: {
  open: boolean;
  onClose: () => void;
  existing?: Account | null;
}) {
  const scrollRef = useKeyboardAware(open);
  const { settings } = useApp();
  const toast = useToast();
  const create = useCreateAccount();
  const update = useUpdateAccount();

  const [name, setName] = useState("");
  const [kind, setKind] = useState<AccountKind>("bank");
  // On an existing account this holds the *current* balance, which is the
  // figure people actually know. The opening balance is an artefact of when
  // the account was created and nobody remembers it.
  const [balance, setBalance] = useState("0");
  const [pending, setPending] = useState<{ current: number; target: number } | null>(null);
  const [note, setNote] = useState("");
  const [adjustedOn, setAdjustedOn] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [billDay, setBillDay] = useState("");
  const [dueDay, setDueDay] = useState("");
  const [currency, setCurrency] = useState(settings.defaultCurrency);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName(existing?.name ?? "");
    setKind(existing?.kind ?? "bank");
    setBalance(existing ? String(Number(existing.currentBalance)) : "0");
    setPending(null);
    setNote("");
    setAdjustedOn(new Date().toISOString().slice(0, 10));
    setCreditLimit(existing?.creditLimit ? String(Number(existing.creditLimit)) : "");
    setBillDay(existing?.billDay ? String(existing.billDay) : "");
    setDueDay(existing?.dueDay ? String(existing.dueDay) : "");
    setCurrency(existing?.currency ?? settings.defaultCurrency);
  }, [open, existing, settings.defaultCurrency]);

  const busy = create.isPending || update.isPending;

  const fields = () => ({
    name: name.trim(),
    kind,
    currency,
    creditLimit: kind === "credit_card" && creditLimit ? creditLimit : null,
    billDay: kind === "credit_card" && billDay ? Number(billDay) : null,
    dueDay: kind === "credit_card" && dueDay ? Number(dueDay) : null,
  });

  const save = async (balanceChange?: BalanceChange) => {
    setError(null);
    try {
      if (existing) {
        await update.mutateAsync({
          id: existing.id,
          input: { ...fields(), balance: balanceChange, version: existing.version },
        });
      } else {
        await create.mutateAsync({ ...fields(), openingBalance: balance.trim() || "0" });
      }
      toast.show(existing ? "Account updated" : "Account added", "success");
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setPending(null);
    }
  };

  const submit = async () => {
    setError(null);
    if (!name.trim()) {
      setError("Give the account a name");
      return;
    }
    // A changed balance is never applied silently: the two ways of moving it
    // have different consequences for history, and only the user knows which
    // one they meant.
    if (existing) {
      const current = parseMoney(existing.currentBalance);
      const target = parseMoney(balance.trim() || "0");
      if (target !== current) {
        setPending({ current, target });
        return;
      }
    }
    await save();
  };

  const symbol = currencySymbol(currency, settings.locale);
  const isLiability = kind === "credit_card" || kind === "loan";
  const money = (units: number) =>
    formatMoney(units, { currency, locale: settings.locale, signed: true });

  if (pending) {
    const diff = pending.target - pending.current;
    const credit = diff > 0;
    return (
      <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
        <DialogTitle sx={{ pb: 1 }}>How should we record this?</DialogTitle>
        <DialogContent dividers sx={{ px: 0 }}>
          <Box sx={{ px: 2.5, pb: 2 }}>
            <Typography variant="body2" color="text.secondary">
              {name.trim() || "This account"} reads{" "}
              {formatMoney(pending.current, { currency, locale: settings.locale })} and you
              set it to {formatMoney(pending.target, { currency, locale: settings.locale })}.
            </Typography>
            <Typography
              variant="h2"
              sx={{ mt: 1, color: credit ? "positive.main" : "negative.main" }}
              className="tabular"
            >
              {money(diff)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {credit ? "a credit of" : "a debit of"}{" "}
              {formatMoney(Math.abs(diff), { currency, locale: settings.locale })}
            </Typography>
          </Box>

          <Divider />
          <ListItemButton
            disabled={busy}
            onClick={() =>
              save({
                target: balance.trim() || "0",
                mode: "adjustment",
                occurredOn: adjustedOn,
                note: note.trim() || null,
              })
            }
            sx={{ px: 2.5, py: 1.5, gap: 1.5, alignItems: "flex-start" }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600 }}>
                Record a {credit ? "credit" : "debit"} entry
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Adds a dated entry for {formatMoney(Math.abs(diff), {
                  currency,
                  locale: settings.locale,
                })}, so your history explains the change. Past balances stay as
                they were.
              </Typography>
            </Box>
            <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled", mt: 0.5 }} />
          </ListItemButton>

          <Box sx={{ px: 2.5, pb: 1.5 }}>
            <Stack direction="row" spacing={1.5}>
              <TextField
                label="Dated" type="date" value={adjustedOn}
                onChange={(e) => setAdjustedOn(e.target.value)}
                size="small" fullWidth={false} sx={{ flex: "1 1 auto" }}
              />
              <TextField
                label="Note (optional)" value={note} size="small"
                onChange={(e) => setNote(e.target.value)}
                placeholder="Balance adjustment"
                sx={{ flex: "2 1 auto" }}
              />
            </Stack>
          </Box>

          <Divider />
          <ListItemButton
            disabled={busy}
            onClick={() => save({ target: balance.trim() || "0", mode: "opening" })}
            sx={{ px: 2.5, py: 1.5, gap: 1.5, alignItems: "flex-start" }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600 }}>Just change the balance</Typography>
              <Typography variant="caption" color="text.secondary">
                Moves the opening figure instead. No entry is recorded, and
                every past balance shifts by {formatMoney(Math.abs(diff), {
                  currency,
                  locale: settings.locale,
                })}.
              </Typography>
            </Box>
            <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled", mt: 0.5 }} />
          </ListItemButton>

          {error && (
            <Box sx={{ px: 2.5, pt: 2 }}>
              <Alert severity="error">{error}</Alert>
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setPending(null)} disabled={busy}>Back</Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{existing ? "Edit account" : "Add account"}</DialogTitle>
      <DialogContent ref={scrollRef} dividers>
        <Stack spacing={2.25} sx={{ pt: 0.5 }}>
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <TextField
            select label="Type" value={kind}
            onChange={(e) => setKind(e.target.value as AccountKind)}
          >
            {ACCOUNT_KINDS.map((k) => (
              <MenuItem key={k.value} value={k.value}>{k.label}</MenuItem>
            ))}
          </TextField>
          <TextField
            select label="Currency" value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            helperText={
              currency === settings.defaultCurrency
                ? undefined
                : `Balances convert to ${settings.defaultCurrency} for your totals.`
            }
          >
            {CURRENCIES.map((c) => (
              <MenuItem key={c} value={c}>{c}</MenuItem>
            ))}
          </TextField>
          <TextField
            label={existing ? "Current balance" : "Opening balance"}
            value={balance}
            onChange={(e) => setBalance(e.target.value.replace(/[^0-9.-]/g, ""))}
            inputMode="decimal"
            helperText={
              existing
                ? isLiability
                  ? "What the account reads today. Negative means you owe."
                  : "What the account reads today. Change it and we will ask how to record the difference."
                : "What is in the account today, before you record anything."
            }
            slotProps={{
              input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> },
            }}
          />
          {kind === "credit_card" && (
            <>
              <TextField
                label="Credit limit" value={creditLimit} inputMode="decimal"
                onChange={(e) => setCreditLimit(e.target.value.replace(/[^0-9.]/g, ""))}
                slotProps={{
                  input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> },
                }}
              />
              <Stack direction="row" spacing={1.5}>
                <TextField
                  label="Statement day" value={billDay} inputMode="numeric"
                  onChange={(e) => setBillDay(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
                />
                <TextField
                  label="Due day" value={dueDay} inputMode="numeric"
                  onChange={(e) => setDueDay(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
                />
              </Stack>
            </>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 2.5, py: 2 }}>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={submit} disabled={busy}>
          {existing ? "Save" : "Add"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
