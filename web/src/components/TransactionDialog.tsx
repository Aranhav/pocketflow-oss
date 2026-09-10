"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import CloseIcon from "@mui/icons-material/Close";

import { useApp } from "@/lib/app-context";
import { currencySymbol, newClientRef } from "@/lib/money";
import type { Transaction, TxnKind } from "@/lib/types";
import Autocomplete from "@mui/material/Autocomplete";
import Typography from "@mui/material/Typography";
import {
  useAccounts, useCategories, useCreateTransaction, useDeleteTransaction,
  usePayeeSuggestions, useUpdateTransaction,
} from "@/hooks/queries";
import { AccountPicker } from "./AccountPicker";
import { CategoryPicker } from "./CategoryPicker";
import { FormRow } from "./FormRow";
import { useToast } from "./Toast";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";

const now = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
};

/** Big enough to read back at a glance; a touch bigger where there is room. */
const AMOUNT_SIZE = { xs: 32, sm: 36 };
/** The currency symbol rides with it, a size down so the figure still leads. */
const SYMBOL_SIZE = { xs: 24, sm: 27 };

/**
 * A value that stops changing for `ms` before it is passed on.
 *
 * Suggestions are refetched from the payee text *and* the account, category and
 * kind, any of which can change several times in a second while a form is being
 * filled in. Without this each of those is a round trip.
 */
function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** Borderless input, so a form row reads as a line of text rather than a box. */
const bare = {
  input: { disableUnderline: false },
} as const;

export function TransactionDialog({
  open,
  onClose,
  existing,
  initialKind,
}: {
  open: boolean;
  onClose: () => void;
  existing?: Transaction | null;
  initialKind?: TxnKind;
}) {
  const scrollRef = useKeyboardAware(open);
  const { settings } = useApp();
  const toast = useToast();
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories(true);

  const create = useCreateTransaction();
  const update = useUpdateTransaction();
  const remove = useDeleteTransaction();

  const [kind, setKind] = useState<TxnKind>(initialKind ?? "expense");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(now().date);
  const [occurredTime, setOccurredTime] = useState(now().time);
  const [payee, setPayee] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Suggestions are only worth fetching while the field is in play, and they
  // follow the entry: what you have paid from this account, filed under this
  // category, comes first. Debounced so typing a payee -- or flicking through
  // categories -- does not fire a request per keystroke.
  const [payeeFocused, setPayeeFocused] = useState(false);
  const payeeContext = useMemo(
    () => ({ accountId: accountId || null, categoryId: categoryId || null, kind }),
    [accountId, categoryId, kind],
  );
  const { data: payeeOptions = [] } = usePayeeSuggestions(
    useDebounced(payee),
    open && payeeFocused,
    useDebounced(payeeContext),
  );

  const resetEntry = (keepContext: boolean) => {
    setAmount("");
    setPayee("");
    setNotes("");
    if (!keepContext) {
      setCategoryId("");
      setOccurredOn(now().date);
      setOccurredTime(now().time);
    }
  };

  // Seeding the form is an *opening* event, not a rendering one.
  //
  // `accounts` used to be a dependency here, and it changes identity every time
  // the accounts query refetches -- which it does immediately after every save.
  // So "Save & add another" wiped the category and date it had just been asked
  // to keep, and a background refetch mid-entry could blank a half-typed row.
  // The account default is filled in separately below, which is the only thing
  // this effect actually needed `accounts` for.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    setError(null);
    if (existing) {
      setKind(existing.kind);
      setAccountId(existing.accountId);
      setToAccountId(existing.toAccountId ?? "");
      setCategoryId(existing.categoryId ?? "");
      setAmount(String(Number(existing.amount)));
      setOccurredOn(existing.occurredOn);
      setOccurredTime(existing.occurredTime?.slice(0, 5) ?? "");
      setPayee(existing.payee ?? "");
      setNotes(existing.notes ?? "");
    } else {
      const stamp = now();
      setKind(initialKind ?? "expense");
      // Cleared here and refilled by the effect below, in that order.
      setAccountId("");
      setToAccountId("");
      setCategoryId("");
      setAmount("");
      setOccurredOn(stamp.date);
      setOccurredTime(stamp.time);
      setPayee("");
      setNotes("");
    }
  }, [open, existing, initialKind]);

  // Fills the account only while it is still blank, so a list arriving late
  // (or refreshing) can never overwrite a choice the user has already made.
  useEffect(() => {
    if (!open || existing) return;
    // The chosen default first, then whatever is listed first.
    const preferred = accounts.find((a) => a.id === settings.defaultAccountId && !a.archivedAt);
    setAccountId((current) => current || preferred?.id || accounts[0]?.id || "");
  }, [open, existing, accounts]);

  // Categories are typed, so switching income<->expense drops a now-invalid
  // pick. An archived category on an old entry still counts as valid.
  useEffect(() => {
    if (kind === "transfer" || !categoryId) return;
    const wanted = kind === "income" ? "income" : "expense";
    const chosen = categories.find((c) => c.id === categoryId);
    if (chosen && chosen.kind !== wanted) setCategoryId("");
  }, [kind, categories, categoryId]);

  const busy = create.isPending || update.isPending || remove.isPending;

  const build = () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return "Enter an amount greater than zero";
    if (!accountId) return "Choose an account";
    if (kind === "transfer" && (!toAccountId || toAccountId === accountId)) {
      return "Choose a different account to transfer to";
    }
    if (kind !== "transfer" && !categoryId) return "Choose a category";
    return null;
  };

  const payload = () => ({
    accountId,
    toAccountId: kind === "transfer" ? toAccountId : null,
    kind,
    amount: amount.trim(),
    occurredOn,
    occurredTime: occurredTime ? `${occurredTime}:00` : null,
    categoryId: kind === "transfer" ? null : categoryId,
    payee: payee.trim() || null,
    notes: notes.trim() || null,
  });

  const submit = async (keepOpen: boolean) => {
    const problem = build();
    if (problem) return setError(problem);
    setError(null);
    try {
      if (existing) {
        await update.mutateAsync({
          id: existing.id,
          input: { ...payload(), version: existing.version },
        });
        toast.show("Transaction updated", "success");
        onClose();
        return;
      }
      await create.mutateAsync({ ...payload(), clientRef: newClientRef() });
      if (keepOpen) {
        // Entering a day's receipts in one sitting is the common case; keeping
        // the account, date and category saves retyping the same context.
        toast.show("Saved — add another", "success");
        resetEntry(true);
      } else {
        toast.show("Transaction added", "success");
        onClose();
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const del = async () => {
    if (!existing) return;
    try {
      await remove.mutateAsync(existing.id);
      toast.show("Transaction deleted", "success");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const symbol = currencySymbol(settings.defaultCurrency, settings.locale);

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1, py: 1.5 }}>
        {existing ? "Edit" : "Add"}
        <IconButton onClick={onClose} sx={{ ml: "auto" }} aria-label="Close" disabled={busy}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      {/* What kind of entry this is comes first, because it decides what the
          rest of the sheet even means -- a category or a second account, a
          payee or a source. Outside the scrolling content, so it is still both
          visible and switchable once the keyboard has pushed the form up. */}
      <ToggleButtonGroup
        exclusive
        fullWidth
        value={kind}
        onChange={(_, v) => v && setKind(v)}
        sx={{ px: 2.5, pb: 1.5, "& .MuiToggleButton-root": { minHeight: 44 } }}
      >
        <ToggleButton value="expense">Expense</ToggleButton>
        <ToggleButton value="income">Income</ToggleButton>
        <ToggleButton value="transfer">Transfer</ToggleButton>
      </ToggleButtonGroup>

      <DialogContent ref={scrollRef} dividers sx={{ px: 2.5 }}>
        {/* The amount leads the fields. It is the one every entry has, the one
            people open this sheet to type, and the only one worth reading back
            at a glance -- so it is set large enough to check from arm's length
            rather than sized like the rows beneath it. */}
        <FormRow label="Amount">
          <TextField
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
            placeholder="0"
            variant="standard"
            // The theme sets every input to 16px so iOS cannot zoom the page on
            // focus, and that rule is on the input element itself -- so the size
            // has to be set there too. An `sx` on the wrapper (which is where
            // this lived) lost to it silently, which is why the amount had been
            // rendering at body size despite asking for 24px.
            sx={{
              "& .MuiInputBase-input": {
                fontSize: AMOUNT_SIZE,
                fontWeight: 700,
                lineHeight: 1.25,
                paddingBottom: "2px",
              },
            }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    {/* Scaled with the figure: a 16px symbol beside a 36px
                        number reads as a footnote rather than a currency. */}
                    <Box component="span" sx={{ fontSize: SYMBOL_SIZE, fontWeight: 600, opacity: 0.75 }}>
                      {symbol}
                    </Box>
                  </InputAdornment>
                ),
              },
              // No autoFocus: mobile browsers ignore programmatic focus and the
              // keyboard never appears, so the field looks broken. Tapping it is
              // a real gesture and opens the keyboard reliably -- but only the
              // right keyboard if `inputmode` reaches the input, and a bare
              // `inputMode` prop on TextField stops at the wrapper.
              htmlInput: { inputMode: "decimal", "aria-label": "Amount" },
            }}
          />
        </FormRow>

        <FormRow label={kind === "transfer" ? "From" : "Account"}>
          <AccountPicker
            value={accountId}
            onChange={setAccountId}
            label={kind === "transfer" ? "From account" : "Account"}
            exclude={kind === "transfer" ? toAccountId : undefined}
            variant="bare"
          />
        </FormRow>

        {kind === "transfer" ? (
          <FormRow label="To">
            <AccountPicker
              value={toAccountId}
              onChange={setToAccountId}
              label="To account"
              exclude={accountId}
              variant="bare"
            />
          </FormRow>
        ) : (
          <FormRow label="Category">
            <CategoryPicker
              value={categoryId}
              onChange={setCategoryId}
              kind={kind === "income" ? "income" : "expense"}
              label="Category"
              variant="bare"
            />
          </FormRow>
        )}

        <FormRow label="When">
          <Stack direction="row" spacing={1}>
            <TextField
              type="date" value={occurredOn} variant="standard" fullWidth={false}
              onChange={(e) => setOccurredOn(e.target.value)}
              sx={{ flex: "1 1 auto" }}
            />
            <TextField
              type="time" value={occurredTime} variant="standard" fullWidth={false}
              onChange={(e) => setOccurredTime(e.target.value)}
              sx={{ width: 110 }}
            />
          </Stack>
        </FormRow>

        <FormRow label={kind === "income" ? "Source" : "Payee"}>
          <Autocomplete
            freeSolo
            disableClearable
            options={payeeOptions}
            filterOptions={(x) => x}
            inputValue={payee}
            onInputChange={(_, v) => setPayee(v)}
            getOptionLabel={(o) => (typeof o === "string" ? o : o.payee)}
            onChange={(_, chosen) => {
              if (!chosen || typeof chosen === "string") return;
              setPayee(chosen.payee);
              // The point of the suggestion: stop re-picking the category and
              // account for a shop you visit every week. Only fills blanks, so
              // it never overwrites a deliberate choice.
              if (!categoryId && chosen.categoryId && chosen.kind === kind) {
                setCategoryId(chosen.categoryId);
              }
              if (chosen.accountId && !existing) setAccountId(chosen.accountId);
            }}
            renderOption={(props, option) => (
              <Box component="li" {...props} key={option.payee}>
                <Stack sx={{ minWidth: 0 }}>
                  <Typography noWrap>{option.payee}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    used {option.uses} time{option.uses === 1 ? "" : "s"}
                  </Typography>
                </Stack>
              </Box>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                variant="standard"
                placeholder={kind === "income" ? "Employer, client…" : "Shop, person…"}
                onFocus={() => setPayeeFocused(true)}
              />
            )}
          />
        </FormRow>

        <FormRow label="Note" align="flex-start">
          <TextField
            value={notes} variant="standard" multiline minRows={1}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional"
          />
        </FormRow>

        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>

      <DialogActions sx={{ px: 2.5, py: 2, gap: 1 }}>
        {existing && (
          <Button color="error" onClick={del} disabled={busy} sx={{ mr: "auto" }}>
            Delete
          </Button>
        )}
        {!existing && (
          <Button onClick={() => submit(true)} disabled={busy} variant="outlined">
            Save &amp; add another
          </Button>
        )}
        <Button variant="contained" onClick={() => submit(false)} disabled={busy}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
