"use client";

import { useEffect, useState, useMemo } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import InputAdornment from "@mui/material/InputAdornment";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";

import { useApp } from "@/lib/app-context";
import { currencySymbol, formatMoney, parseMoney, newClientRef } from "@/lib/money";
import type { Account } from "@/lib/types";
import { useAccounts, useCreateTransaction } from "@/hooks/queries";
import { AccountPicker } from "./AccountPicker";
import { FormRow } from "./FormRow";
import { useToast } from "./Toast";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";

const todayIso = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * Paying a card bill is a transfer from a bank or cash account to the card,
 * and doing it by hand means remembering the exact figure and picking the
 * right two accounts. This offers the two amounts the bank actually asks for
 * and records the transfer.
 */
export function PayCardDialog({
  card,
  open,
  onClose,
}: {
  card: Account;
  open: boolean;
  onClose: () => void;
}) {
  const scrollRef = useKeyboardAware(open);
  const { settings } = useApp();
  const toast = useToast();
  const { data: accounts = [] } = useAccounts();
  const create = useCreateTransaction();

  const payable = parseMoney(card.billed);
  const outstanding = -parseMoney(card.currentBalance);

  const [choice, setChoice] = useState<"payable" | "outstanding" | "custom">("payable");
  const [amount, setAmount] = useState("");
  const [fromId, setFromId] = useState("");
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);

  // Only accounts money can actually come from.
  const sources = accounts.filter(
    (a) => a.id !== card.id && ["bank", "bank_savings", "bank_checking", "cash", "wallet"].includes(a.kind),
  );
  const sourceIds = useMemo(() => new Set(sources.map((a) => a.id)), [sources]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDate(todayIso());
    const preferred = payable > 0 ? "payable" : "outstanding";
    setChoice(preferred);
    setAmount(String((preferred === "payable" ? payable : outstanding) / 10000));
    // Default to whichever source account has the most in it.
    const richest = [...sources].sort(
      (a, b) => parseMoney(b.currentBalance) - parseMoney(a.currentBalance),
    )[0];
    setFromId(richest?.id ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (next: "payable" | "outstanding" | "custom") => {
    setChoice(next);
    if (next === "payable") setAmount(String(payable / 10000));
    if (next === "outstanding") setAmount(String(outstanding / 10000));
  };

  const submit = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setError("Enter an amount greater than zero");
    if (!fromId) return setError("Choose the account to pay from");
    setError(null);
    try {
      await create.mutateAsync({
        accountId: fromId,
        toAccountId: card.id,
        kind: "transfer",
        amount: amount.trim(),
        occurredOn: date,
        payee: `${card.name} payment`,
        clientRef: newClientRef(),
      });
      toast.show("Payment recorded", "success");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const money = (units: number) =>
    formatMoney(units, { currency: settings.defaultCurrency, locale: settings.locale });
  const symbol = currencySymbol(card.currency, settings.locale);

  return (
    <Dialog open={open} onClose={create.isPending ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>Pay {card.name}</DialogTitle>
      <DialogContent ref={scrollRef} dividers>
        <Stack spacing={2}>
          <ToggleButtonGroup
            exclusive
            fullWidth
            value={choice}
            onChange={(_, v) => v && pick(v)}
            size="small"
          >
            <ToggleButton value="payable" disabled={payable <= 0}>
              Statement
            </ToggleButton>
            <ToggleButton value="outstanding" disabled={outstanding <= 0}>
              Full balance
            </ToggleButton>
            <ToggleButton value="custom">Other</ToggleButton>
          </ToggleButtonGroup>

          <Typography variant="caption" color="text.secondary">
            {payable > 0
              ? `${money(payable)} is due${
                  card.dueDate
                    ? ` by ${new Date(`${card.dueDate}T00:00:00`).toLocaleDateString(undefined, {
                        day: "numeric",
                        month: "short",
                      })}`
                    : ""
                }. The full balance is ${money(outstanding)}.`
              : `Nothing is due right now. The current balance is ${money(outstanding)}.`}
          </Typography>

          <FormRow label="Amount">
            <TextField
              value={amount}
              variant="standard"
              inputMode="decimal"
              onChange={(e) => {
                setAmount(e.target.value.replace(/[^0-9.]/g, ""));
                setChoice("custom");
              }}
              slotProps={{
                input: {
                  startAdornment: <InputAdornment position="start">{symbol}</InputAdornment>,
                  sx: { fontSize: 22, fontWeight: 700 },
                },
              }}
            />
          </FormRow>

          <FormRow label="From">
            <AccountPicker
              value={fromId}
              onChange={setFromId}
              label="Pay from"
              filter={(a) => sourceIds.has(a.id)}
              variant="bare"
            />
          </FormRow>

          <FormRow label="Date">
            <TextField
              type="date" value={date} variant="standard"
              onChange={(e) => setDate(e.target.value)}
            />
          </FormRow>

          {sources.length === 0 && (
            <Alert severity="warning">
              You need a bank, cash or wallet account to pay from.
            </Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 2.5, py: 2 }}>
        <Button onClick={onClose} disabled={create.isPending}>Cancel</Button>
        <Button variant="contained" onClick={submit} disabled={create.isPending || !sources.length}>
          Record payment
        </Button>
      </DialogActions>
    </Dialog>
  );
}
