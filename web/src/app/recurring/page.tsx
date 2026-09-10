"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RepeatIcon from "@mui/icons-material/Repeat";

import {
  useAccounts, useArchiveRecurring, useCreateRecurring, useRecurring, useRunRecurring,
  useUpdateRecurring,
} from "@/hooks/queries";
import { useApp } from "@/lib/app-context";
import { currencySymbol, parseMoney } from "@/lib/money";
import type { RecurringInput } from "@/lib/repo";
import type { RecurFreq, RecurringTransaction, TxnKind } from "@/lib/types";
import { AccountPicker } from "@/components/AccountPicker";
import { CategoryPicker } from "@/components/CategoryPicker";
import { FormRow } from "@/components/FormRow";
import { EmptyState, ListSkeleton, Money } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";
import { registerPrimaryAction } from "@/components/fab-store";

const FREQUENCIES: { value: RecurFreq; label: string }[] = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const todayIso = () => new Date().toISOString().slice(0, 10);

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric",
  });

export default function RecurringPage() {
  const { data: rules = [], isLoading } = useRecurring();
  const { data: accounts = [] } = useAccounts();
  const create = useCreateRecurring();
  const update = useUpdateRecurring();
  const archive = useArchiveRecurring();
  const run = useRunRecurring();
  const toast = useToast();
  const { settings } = useApp();

  const [open, setOpen] = useState(false);
  // Null while adding; the rule being changed while editing. The same dialog
  // does both, because a schedule you are correcting looks exactly like one
  // you are writing -- only fewer of the fields can move.
  const [editing, setEditing] = useState<RecurringTransaction | null>(null);
  const [kind, setKind] = useState<TxnKind>("expense");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<RecurFreq>("monthly");
  const [startDate, setStartDate] = useState(todayIso());
  const [payee, setPayee] = useState("");
  const [notes, setNotes] = useState("");
  const [endDate, setEndDate] = useState("");
  const [nextDueDate, setNextDueDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setEditing(null);
    setError(null);
    setKind("expense");
    setCategoryId("");
    setAmount("");
    setFrequency("monthly");
    setStartDate(todayIso());
    setPayee("");
    setNotes("");
    setEndDate("");
    setOpen(true);
  };

  const openEdit = (rule: RecurringTransaction) => {
    setEditing(rule);
    setError(null);
    setAmount(rule.amount);
    setPayee(rule.payee ?? "");
    setNotes(rule.notes ?? "");
    setEndDate(rule.endDate ?? "");
    setNextDueDate(rule.nextDueDate);
    setOpen(true);
  };

  useEffect(() => {
    if (open && !editing && !accountId) setAccountId(accounts[0]?.id ?? "");
  }, [open, editing, accounts, accountId]);

  useEffect(() => registerPrimaryAction({ label: "New schedule", run: openCreate }), []);

  const submit = async () => {
    setError(null);
    if (!Number(amount)) return setError("Enter an amount");

    if (editing) {
      // Only the fields a live schedule can safely change. Version goes with
      // them so an edit built on a stale copy is refused rather than winning
      // by arriving last.
      const input = {
        amount: amount.trim(),
        payee: payee.trim() || null,
        notes: notes.trim() || null,
        endDate: endDate || null,
        nextDueDate,
        version: editing.version,
      } as unknown as Partial<RecurringInput>;
      try {
        await update.mutateAsync({ id: editing.id, input });
        toast.show("Schedule updated", "success");
        setOpen(false);
        setEditing(null);
      } catch (e) {
        setError((e as Error).message);
      }
      return;
    }

    if (!accountId) return setError("Choose an account");
    if (kind !== "transfer" && !categoryId) return setError("Choose a category");
    try {
      await create.mutateAsync({
        accountId, kind, amount: amount.trim(),
        categoryId: kind === "transfer" ? null : categoryId,
        payee: payee.trim() || null,
        frequency, intervalN: 1, startDate,
      });
      toast.show("Schedule created", "success");
      setOpen(false);
      setAmount("");
      setPayee("");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const symbol = currencySymbol(settings.defaultCurrency, settings.locale);

  const scrollRef = useKeyboardAware(open);
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 0 }}>
          Schedules record themselves when they fall due, catching up if the app
          has not been opened for a while.
        </Typography>
        <Button
          size="small"
          startIcon={<PlayArrowIcon />}
          onClick={async () => {
            const result = await run.mutateAsync();
            toast.show(
              result.created > 0
                ? `Added ${result.created} due transaction${result.created === 1 ? "" : "s"}`
                : "Nothing was due",
              "success",
            );
          }}
          disabled={run.isPending}
          sx={{ flexShrink: 0 }}
        >
          Run due now
        </Button>
        {/* The floating + does this on a phone; desktop has no FAB. */}
        <Button
          size="small"
          variant="contained"
          startIcon={<AddIcon />}
          onClick={openCreate}
          sx={{ flexShrink: 0, display: { xs: "none", sm: "inline-flex" } }}
        >
          New schedule
        </Button>
      </Stack>

      <Card sx={{ overflow: "hidden" }}>
        {isLoading ? (
          <ListSkeleton />
        ) : rules.length === 0 ? (
          <EmptyState
            icon={<RepeatIcon />}
            title="No repeating transactions"
            description="Rent, salary, subscriptions — set them once and they record themselves."
            action={<Button variant="contained" onClick={openCreate}>Add a schedule</Button>}
          />
        ) : (
          rules.map((r) => {
            // Amounts are stored unsigned, so a bill and a salary looked
            // identical -- both rendered green. The direction has to come from
            // the kind, exactly as it does in the ledger.
            const units = parseMoney(r.amount);
            const signed = r.kind === "income" ? units : -units;

            return (
              <Stack
                key={r.id}
                direction="row"
                sx={{
                  alignItems: "center",
                  pr: 0.5,
                  borderBottom: "1px solid",
                  borderColor: "divider",
                  "&:last-of-type": { borderBottom: "none" },
                }}
              >
                <ButtonBase
                  onClick={() => openEdit(r)}
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    display: "flex",
                    textAlign: "left",
                    alignItems: "center",
                    gap: 1,
                    pl: 2,
                    pr: 1,
                    py: 1.25,
                    "&:hover": { bgcolor: "action.hover" },
                  }}
                >
                  <Stack sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", minWidth: 0 }}>
                      <Typography
                        sx={{
                          fontWeight: 600,
                          minWidth: 0,
                          // Two lines rather than an ellipsis: "Dilshad Garden
                          // Rent" and "Dilshad Garden Maintenance" are otherwise
                          // the same three words followed by a full stop.
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                          lineHeight: 1.3,
                        }}
                      >
                        {r.payee || r.categoryName || "Scheduled"}
                      </Typography>
                      <Chip
                        size="small"
                        label={r.frequency}
                        sx={{ height: 18, flexShrink: 0, textTransform: "capitalize" }}
                      />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      {longDate(r.nextDueDate)}
                      {" · "}
                      {r.accountName}
                    </Typography>
                  </Stack>

                  {/* Laid out in the flow rather than as a ListItem
                      secondaryAction, which is absolutely positioned and was
                      printing the delete button straight on top of the amount. */}
                  <Money value={signed} colored={r.kind !== "transfer"} bold sx={{ flexShrink: 0 }} />
                </ButtonBase>
                <IconButton
                  aria-label={`Remove ${r.payee || "schedule"}`}
                  size="small"
                  sx={{ flexShrink: 0 }}
                  onClick={async () => {
                    try {
                      await archive.mutateAsync(r.id);
                      toast.show("Schedule removed", "success");
                    } catch (e) {
                      toast.show((e as Error).message, "error");
                    }
                  }}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Stack>
            );
          })
        )}
      </Card>

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{editing ? "Edit schedule" : "New schedule"}</DialogTitle>
        <DialogContent ref={scrollRef} dividers>
          <Stack spacing={2.25} sx={{ pt: 0.5 }}>
            {editing ? (
              <>
                {/* What the rule already is. Changing any of it would rewrite
                    history the past occurrences were booked against, so it is
                    shown rather than offered. */}
                <Box>
                  <FormRow label="Account">
                    <Typography variant="body2">{editing.accountName}</Typography>
                  </FormRow>
                  <FormRow label="Type">
                    <Typography variant="body2" sx={{ textTransform: "capitalize" }}>
                      {editing.kind}
                    </Typography>
                  </FormRow>
                  <FormRow label="Category">
                    <Typography variant="body2">{editing.categoryName ?? "—"}</Typography>
                  </FormRow>
                  <FormRow label="Repeats">
                    <Typography variant="body2" sx={{ textTransform: "capitalize" }}>
                      {editing.frequency}
                    </Typography>
                  </FormRow>
                  <FormRow label="Started">
                    <Typography variant="body2">{longDate(editing.startDate)}</Typography>
                  </FormRow>
                  <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                    Delete and recreate to change these.
                  </Typography>
                </Box>

                <TextField
                  label="Amount" value={amount} inputMode="decimal"
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
                  slotProps={{
                    input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> },
                  }}
                />
                <TextField label="Description" value={payee} onChange={(e) => setPayee(e.target.value)} />
                <TextField
                  label="Notes" value={notes} multiline minRows={2}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <TextField
                  label="Next due" type="date" value={nextDueDate}
                  onChange={(e) => setNextDueDate(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                <TextField
                  label="Ends" type="date" value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  helperText="Leave empty to keep repeating."
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </>
            ) : (
              <>
                <ToggleButtonGroup
                  exclusive fullWidth value={kind}
                  onChange={(_, v) => v && setKind(v)}
                >
                  <ToggleButton value="expense">Expense</ToggleButton>
                  <ToggleButton value="income">Income</ToggleButton>
                </ToggleButtonGroup>
                <TextField
                  label="Amount" value={amount} inputMode="decimal"
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
                  slotProps={{
                    input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> },
                  }}
                />
                <AccountPicker value={accountId} onChange={setAccountId} label="Account" />
                <CategoryPicker
                  value={categoryId}
                  onChange={setCategoryId}
                  kind={kind === "income" ? "income" : "expense"}
                />
                <TextField select label="Repeats" value={frequency} onChange={(e) => setFrequency(e.target.value as RecurFreq)}>
                  {FREQUENCIES.map((f) => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
                </TextField>
                <TextField
                  label="Starting" type="date" value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                <TextField label="Description" value={payee} onChange={(e) => setPayee(e.target.value)} />
              </>
            )}
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={submit}
            disabled={create.isPending || update.isPending}
          >
            {editing ? "Save" : "Create"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
