"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Card from "@mui/material/Card";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import AddIcon from "@mui/icons-material/Add";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import SavingsIcon from "@mui/icons-material/Savings";

import {
  useArchiveBudget, useBudgets, useCreateBudget, useUpdateBudget,
} from "@/hooks/queries";
import { useApp } from "@/lib/app-context";
import { currencySymbol, formatMoney, parseMoney } from "@/lib/money";
import type { Budget } from "@/lib/types";
import { CategoryPicker } from "@/components/CategoryPicker";
import { SummaryStrip } from "@/components/SummaryStrip";
import { EmptyState, ListSkeleton } from "@/components/ui";
import { readableText } from "@/components/format";
import { useToast } from "@/components/Toast";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";
import { registerPrimaryAction } from "@/components/fab-store";

interface Editor {
  /** Absent for a new budget; present when an existing cap is being changed. */
  id?: string;
  categoryId: string;
  categoryName?: string;
  amount: string;
}

/** The amount as a person would type it back in: "5000", not "5000.0000". */
const editableAmount = (value: string) => String(parseMoney(value) / 10000);

export default function BudgetsPage() {
  // A month at a time, navigated the way the activity ledger is. Forward is
  // allowed: a cap for next month is a perfectly ordinary thing to set.
  const [offset, setOffset] = useState(0);
  const cursor = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + offset, 1);
  }, [offset]);
  const year = cursor.getFullYear();
  const month = cursor.getMonth() + 1;

  const { data: budgets = [], isLoading } = useBudgets(year, month);
  const create = useCreateBudget();
  const update = useUpdateBudget();
  const archive = useArchiveBudget();
  const toast = useToast();
  const theme = useTheme();
  const { settings } = useApp();

  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openNew = () => {
    setError(null);
    setEditor({ categoryId: "", amount: "" });
  };

  const openEdit = (b: Budget) => {
    setError(null);
    setEditor({
      id: b.id,
      categoryId: b.categoryId,
      categoryName: b.categoryName,
      amount: editableAmount(b.amount),
    });
  };

  // The floating + on this page makes a budget, not a transaction.
  useEffect(() => registerPrimaryAction({ label: "New budget", run: openNew }), []);

  const money = (units: number) =>
    formatMoney(units, { currency: settings.defaultCurrency, locale: settings.locale });

  const totals = useMemo(() => {
    const budgeted = budgets.reduce((s, b) => s + parseMoney(b.amount), 0);
    const spent = budgets.reduce((s, b) => s + parseMoney(b.spent), 0);
    return { budgeted, spent, left: budgeted - spent };
  }, [budgets]);

  const submit = async () => {
    if (!editor) return;
    setError(null);
    if (!editor.id && !editor.categoryId) return setError("Choose a category");
    if (!Number(editor.amount)) return setError("Enter an amount");
    try {
      if (editor.id) {
        await update.mutateAsync({ id: editor.id, amount: editor.amount.trim() });
        toast.show("Budget updated", "success");
      } else {
        await create.mutateAsync({
          categoryId: editor.categoryId,
          amount: editor.amount.trim(),
          period: "monthly",
          periodYear: year,
          periodMonth: month,
        });
        toast.show("Budget created", "success");
      }
      setEditor(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async () => {
    if (!editor?.id) return;
    const id = editor.id;
    setEditor(null);
    try {
      await archive.mutateAsync(id);
      toast.show("Budget removed", "success");
    } catch (e) {
      toast.show((e as Error).message, "error");
    }
  };

  const symbol = currencySymbol(settings.defaultCurrency, settings.locale);
  const scrollRef = useKeyboardAware(!!editor);

  return (
    <Stack spacing={1.5}>
      {/* The same month header the ledger uses, so both pages are read the
          same way and the caps line up with the spending that tests them. */}
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "center", gap: 1 }}>
        <IconButton onClick={() => setOffset((m) => m - 1)} aria-label="Previous month">
          <ChevronLeftIcon />
        </IconButton>
        <Typography variant="h3" sx={{ minWidth: 150, textAlign: "center" }}>
          {cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </Typography>
        <IconButton onClick={() => setOffset((m) => m + 1)} aria-label="Next month">
          <ChevronRightIcon />
        </IconButton>
      </Stack>

      <SummaryStrip
        loading={isLoading}
        items={[
          { label: "Budgeted", value: totals.budgeted },
          { label: "Spent", value: totals.spent, tone: "negative" },
          { label: "Left", value: totals.left, tone: "auto" },
        ]}
      />

      <Card sx={{ overflow: "hidden" }}>
        {isLoading ? (
          <ListSkeleton rows={5} />
        ) : budgets.length === 0 ? (
          <EmptyState
            icon={<SavingsIcon />}
            title="No budgets for this month"
            description="Set a monthly cap on a category and track how much is left."
            action={<Button variant="contained" onClick={openNew}>Add a budget</Button>}
          />
        ) : (
          <>
            {budgets.map((b) => {
              const spent = parseMoney(b.spent);
              const limit = parseMoney(b.amount);
              const pct = limit > 0 ? (spent / limit) * 100 : 0;
              const over = spent > limit;
              // The category's own colour, nudged until it can be read as
              // small text — the ledger marks a row the same way.
              const tint = b.categoryColor
                ? readableText(b.categoryColor, theme.palette.mode)
                : "text.primary";
              return (
                <ButtonBase
                  key={b.id}
                  onClick={() => openEdit(b)}
                  sx={{
                    display: "block",
                    width: "100%",
                    textAlign: "left",
                    px: 2,
                    py: 1.25,
                    minHeight: 64,
                    borderBottom: "1px solid",
                    borderColor: "divider",
                    "@media (hover: hover)": { "&:hover": { bgcolor: "action.hover" } },
                  }}
                >
                  <Stack direction="row" spacing={1.5} sx={{ alignItems: "baseline" }}>
                    <Typography
                      noWrap
                      sx={{ flex: 1, minWidth: 0, fontWeight: 600, color: tint }}
                    >
                      {b.categoryName}
                    </Typography>
                    <Typography
                      variant="body2"
                      className="tabular"
                      sx={{
                        fontWeight: 700,
                        flexShrink: 0,
                        color: over ? "negative.main" : "positive.main",
                      }}
                    >
                      {money(Math.abs(limit - spent))}{" "}
                      <Box component="span" sx={{ fontWeight: 500, fontSize: "0.75rem" }}>
                        {over ? "over" : "left"}
                      </Box>
                    </Typography>
                  </Stack>

                  <Typography
                    variant="caption"
                    color="text.secondary"
                    className="tabular"
                    sx={{ display: "block" }}
                  >
                    {money(spent)} of {money(limit)}
                  </Typography>

                  <LinearProgress
                    variant="determinate"
                    value={Math.min(pct, 100)}
                    color={over ? "error" : pct > 85 ? "warning" : "primary"}
                    // A neutral track: MUI tints it with the bar's own colour,
                    // which at nothing-spent-yet reads as a full bar.
                    sx={{ height: 4, borderRadius: 2, mt: 0.75, bgcolor: "action.hover" }}
                  />
                </ButtonBase>
              );
            })}

            {/* Desktop has no floating +, so the list carries its own way in. */}
            <ButtonBase
              onClick={openNew}
              sx={{
                display: "flex",
                width: "100%",
                minHeight: 48,
                px: 2,
                py: 1.25,
                gap: 1,
                justifyContent: "flex-start",
                color: "interactive",
                "@media (hover: hover)": { "&:hover": { bgcolor: "action.hover" } },
              }}
            >
              <AddIcon fontSize="small" />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>New budget</Typography>
            </ButtonBase>
          </>
        )}
      </Card>

      <Dialog open={!!editor} onClose={() => setEditor(null)} fullWidth maxWidth="xs">
        <DialogTitle>{editor?.id ? editor.categoryName : "New budget"}</DialogTitle>
        <DialogContent ref={scrollRef} dividers>
          <Stack spacing={2.25} sx={{ pt: 0.5 }}>
            {!editor?.id && (
              <CategoryPicker
                value={editor?.categoryId ?? ""}
                onChange={(id) => setEditor((s) => (s ? { ...s, categoryId: id } : s))}
                kind="expense"
                parentsOnly
                helperText="Spending in its subcategories counts towards this budget."
              />
            )}
            <TextField
              label="Monthly limit"
              value={editor?.amount ?? ""}
              inputMode="decimal"
              onChange={(e) =>
                setEditor((s) =>
                  s ? { ...s, amount: e.target.value.replace(/[^0-9.]/g, "") } : s,
                )
              }
              slotProps={{
                input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> },
              }}
            />
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          {editor?.id && (
            <Button color="error" onClick={remove} sx={{ mr: "auto" }}>Remove</Button>
          )}
          <Button onClick={() => setEditor(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={submit}
            disabled={create.isPending || update.isPending}
          >
            {editor?.id ? "Save" : "Create"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
