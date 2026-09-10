"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Collapse from "@mui/material/Collapse";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import { useApp } from "@/lib/app-context";
import { currencySymbol } from "@/lib/money";
import type { CompoundingFreq, Investment, InvestmentKind } from "@/lib/types";
import { useAccounts, useCreateInvestment, useUpdateInvestment } from "@/hooks/queries";
import { AccountPicker } from "./AccountPicker";
import { useToast } from "./Toast";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";

export const INVESTMENT_KINDS: {
  value: InvestmentKind;
  label: string;
  hint: string;
  recurring: boolean;
  formula: boolean;
}[] = [
  { value: "fd", label: "Fixed deposit", hint: "One deposit, fixed rate, fixed term", recurring: false, formula: true },
  { value: "rd", label: "Recurring deposit", hint: "Same amount every month at a fixed rate", recurring: true, formula: true },
  { value: "sip", label: "SIP", hint: "Monthly investment into a fund", recurring: true, formula: true },
  { value: "lumpsum", label: "Lump sum", hint: "One-off investment at an expected rate", recurring: false, formula: true },
  { value: "ppf", label: "PPF", hint: "Public Provident Fund", recurring: true, formula: true },
  { value: "nps", label: "NPS", hint: "National Pension System", recurring: true, formula: false },
  { value: "bond", label: "Bond", hint: "Fixed coupon", recurring: false, formula: true },
  { value: "mutual_fund", label: "Mutual fund", hint: "Enter what it is worth today", recurring: false, formula: false },
  { value: "stock", label: "Stocks", hint: "Enter what it is worth today", recurring: false, formula: false },
  { value: "gold", label: "Gold", hint: "Enter what it is worth today", recurring: false, formula: false },
  { value: "other", label: "Other", hint: "Anything else", recurring: false, formula: false },
];

const COMPOUNDING: { value: CompoundingFreq; label: string }[] = [
  { value: "quarterly", label: "Quarterly (most Indian FDs)" },
  { value: "annual", label: "Yearly" },
  { value: "half_yearly", label: "Half-yearly" },
  { value: "monthly", label: "Monthly" },
  { value: "daily", label: "Daily" },
  { value: "simple", label: "Simple interest (no compounding)" },
];

const todayIso = () => new Date().toISOString().slice(0, 10);

export function InvestmentDialog({
  open,
  onClose,
  existing,
}: {
  open: boolean;
  onClose: () => void;
  existing?: Investment | null;
}) {
  const scrollRef = useKeyboardAware(open);
  const { settings } = useApp();
  const toast = useToast();
  const { data: accounts = [] } = useAccounts();
  const create = useCreateInvestment();
  const update = useUpdateInvestment();

  const [kind, setKind] = useState<InvestmentKind>("fd");
  const [name, setName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [principal, setPrincipal] = useState("");
  const [monthly, setMonthly] = useState("");
  const [rate, setRate] = useState("7");
  const [compounding, setCompounding] = useState<CompoundingFreq>("quarterly");
  const [startDate, setStartDate] = useState(todayIso());
  const [maturityDate, setMaturityDate] = useState("");
  const [currentValue, setCurrentValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (existing) {
      setKind(existing.kind);
      setName(existing.name);
      setAccountId(existing.accountId ?? "");
      setPrincipal(Number(existing.principal) ? String(Number(existing.principal)) : "");
      setMonthly(Number(existing.monthlyContribution) ? String(Number(existing.monthlyContribution)) : "");
      setRate(String(Number(existing.ratePercent)));
      setCompounding(existing.compounding);
      setStartDate(existing.startDate);
      setMaturityDate(existing.maturityDate ?? "");
      setCurrentValue(existing.isManualValue ? String(Number(existing.currentValue)) : "");
    } else {
      setKind("fd");
      setName("");
      setAccountId("");
      setPrincipal("");
      setMonthly("");
      setRate("7");
      setCompounding("quarterly");
      setStartDate(todayIso());
      setMaturityDate("");
      setCurrentValue("");
    }
  }, [open, existing]);

  const meta = INVESTMENT_KINDS.find((k) => k.value === kind)!;
  const busy = create.isPending || update.isPending;
  const symbol = currencySymbol(settings.defaultCurrency, settings.locale);

  const submit = async () => {
    setError(null);
    if (!name.trim()) return setError("Give it a name");
    if (!principal && !monthly && !currentValue) {
      return setError("Enter a starting amount, a monthly amount, or the current value");
    }
    if (maturityDate && maturityDate < startDate) {
      return setError("Maturity cannot be before the start date");
    }

    const input = {
      name: name.trim(),
      kind,
      accountId: accountId || null,
      principal: principal || "0",
      monthlyContribution: monthly || "0",
      ratePercent: rate || "0",
      compounding,
      startDate,
      maturityDate: maturityDate || null,
      currentValueOverride: currentValue || null,
    };

    try {
      if (existing) await update.mutateAsync({ id: existing.id, input });
      else await create.mutateAsync(input);
      toast.show(existing ? "Investment updated" : "Investment added", "success");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{existing ? "Edit investment" : "Add investment"}</DialogTitle>
      <DialogContent ref={scrollRef} dividers>
        <Stack spacing={2.25} sx={{ pt: 0.5 }}>
          <TextField
            select label="Type" value={kind}
            onChange={(e) => {
              const next = e.target.value as InvestmentKind;
              setKind(next);
              const m = INVESTMENT_KINDS.find((k) => k.value === next)!;
              if (m.recurring) setPrincipal("");
              else setMonthly("");
            }}
            helperText={meta.hint}
          >
            {INVESTMENT_KINDS.map((k) => (
              <MenuItem key={k.value} value={k.value}>{k.label}</MenuItem>
            ))}
          </TextField>

          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)}
            placeholder="HDFC 5-year FD" />

          {meta.recurring ? (
            <TextField
              label="Monthly amount" value={monthly} inputMode="decimal"
              onChange={(e) => setMonthly(e.target.value.replace(/[^0-9.]/g, ""))}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> } }}
            />
          ) : (
            <TextField
              label="Amount invested" value={principal} inputMode="decimal"
              onChange={(e) => setPrincipal(e.target.value.replace(/[^0-9.]/g, ""))}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> } }}
            />
          )}

          <Collapse in={meta.formula}>
            <Stack spacing={2.25}>
              <TextField
                label="Rate of return" value={rate} inputMode="decimal"
                onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ""))}
                helperText="Yearly, before tax"
                slotProps={{ input: { endAdornment: <InputAdornment position="end">% a year</InputAdornment> } }}
              />
              <TextField
                select label="Compounding" value={compounding}
                onChange={(e) => setCompounding(e.target.value as CompoundingFreq)}
              >
                {COMPOUNDING.map((c) => (
                  <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>
                ))}
              </TextField>
            </Stack>
          </Collapse>

          <Collapse in={!meta.formula}>
            <TextField
              label="Worth today" value={currentValue} inputMode="decimal"
              onChange={(e) => setCurrentValue(e.target.value.replace(/[^0-9.]/g, ""))}
              helperText="There is no formula for a market price, so this is the figure used."
              slotProps={{ input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> } }}
            />
          </Collapse>

          <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: "wrap" }}>
            <TextField
              label="Started" type="date" value={startDate} fullWidth={false}
              onChange={(e) => setStartDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ flex: "1 1 150px" }}
            />
            <TextField
              label="Matures" type="date" value={maturityDate} fullWidth={false}
              onChange={(e) => setMaturityDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ flex: "1 1 150px" }}
              helperText="Optional"
            />
          </Stack>

          <AccountPicker
            value={accountId}
            onChange={setAccountId}
            label="Held in (optional)"
            allowEmpty
            helperText="Links it to one of your accounts."
          />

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
