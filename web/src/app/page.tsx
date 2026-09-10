"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import SearchIcon from "@mui/icons-material/Search";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";

import { useAccounts, useCategories, useTransactions } from "@/hooks/queries";
import { ScopeChip } from "@/components/ScopeChip";
import { readViewPrefs } from "@/lib/view-prefs";
import { SummaryStrip } from "@/components/SummaryStrip";
import { LedgerRow } from "@/components/LedgerRow";
import { LedgerTable } from "@/components/LedgerTable";
import { EmptyState, ListSkeleton, Money } from "@/components/ui";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import { parseMoney } from "@/lib/money";
import type { ViewScope } from "@/lib/types";
import { pendingAsTransaction, usePendingTransactions } from "@/hooks/useSync";
import { FilterChip, FilterChipRow } from "@/components/FilterChip";
import { useSearchParams } from "next/navigation";

const PAGE = 200;

function monthBounds(offset: number) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() - offset + 1, 0);
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { startDate: iso(start), endDate: iso(end), label: start, isCurrent: offset === 0 };
}

export default function TransactionsPage() {
  // A link can arrive pre-filtered -- a category row on the dashboard, an
  // account's "see transactions" -- so the filters start from the URL.
  const params = useSearchParams();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState(params.get("kind") ?? "");
  const [accountId, setAccountId] = useState(params.get("accountId") ?? "");
  const [categoryId, setCategoryId] = useState(params.get("categoryId") ?? "");
  const [scope, setScope] = useState<ViewScope>("self");
  // Starts on "self" so the server's markup and the first paint agree, then
  // picks up the default the user chose in Settings.
  useEffect(() => setScope(readViewPrefs().scope), []);
  // Months rather than pages: a ledger is read a month at a time.
  const [monthOffset, setMonthOffset] = useState(0);

  const deferredSearch = useDeferredValue(search);
  const theme = useTheme();
  // A table needs width; below md there simply is not any.
  const desktop = useMediaQuery(theme.breakpoints.up("md"));
  const bounds = useMemo(() => monthBounds(monthOffset), [monthOffset]);

  // Searching should look across everything, not just the month on screen.
  const searching = deferredSearch.trim().length > 0;

  const filter = useMemo(
    () => ({
      search: deferredSearch || undefined,
      kind: kind || undefined,
      accountId: accountId || undefined,
      categoryId: categoryId || undefined,
      startDate: searching ? undefined : bounds.startDate,
      endDate: searching ? undefined : bounds.endDate,
      limit: PAGE,
      offset: 0,
      scope,
    }),
    [deferredSearch, kind, accountId, categoryId, bounds, scope, searching],
  );

  const { data, isLoading } = useTransactions(filter);
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();

  // Entries made while offline are merged in so the list reflects what the
  // user just did, rather than appearing to swallow it until the next sync.
  const queued = usePendingTransactions();
  const items = useMemo(() => {
    const rows = data?.items ?? [];
    if (queued.length === 0) return rows;
    const pending = queued
      .map((q) => pendingAsTransaction(q, accounts, categories))
      // Only what the current filter would have shown anyway, so a queued
      // entry does not gatecrash a month or an account it does not belong to.
      .filter((t) => !filter.accountId || t.accountId === filter.accountId)
      .filter((t) => !filter.kind || t.kind === filter.kind)
      .filter((t) => !filter.startDate || t.occurredOn >= filter.startDate)
      .filter((t) => !filter.endDate || t.occurredOn <= filter.endDate)
      // A write that has landed is already in `rows`; showing both would
      // briefly double the amount.
      .filter((t) => !rows.some((r) => r.id === t.id));
    return [...pending, ...rows];
  }, [data, queued, accounts, categories, filter]);
  const total = (data?.total ?? 0) + items.length - (data?.items?.length ?? 0);

  const signed = (t: (typeof items)[number]) => {
    if (t.kind === "transfer") return 0;
    const units = parseMoney(t.amount);
    return t.kind === "income" ? units : -units;
  };

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const t of items) {
      if (t.kind === "income") income += parseMoney(t.amount);
      else if (t.kind === "expense") expense += parseMoney(t.amount);
    }
    return { income, expense, net: income - expense };
  }, [items]);

  // Grouped by day, newest first — the shape a daily ledger is read in.
  const days = useMemo(() => {
    const map = new Map<string, typeof items>();
    for (const t of items) {
      const list = map.get(t.occurredOn) ?? [];
      list.push(t);
      map.set(t.occurredOn, list);
    }
    return [...map.entries()].map(([day, rows]) => ({
      day,
      rows,
      income: rows.filter((r) => r.kind === "income").reduce((s, r) => s + parseMoney(r.amount), 0),
      expense: rows.filter((r) => r.kind === "expense").reduce((s, r) => s + parseMoney(r.amount), 0),
    }));
  }, [items]);

  return (
    <Stack spacing={1.5}>
      {/* Month navigation, disabled while a search is spanning all time. */}
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "center", gap: 1 }}>
        <IconButton
          onClick={() => setMonthOffset((m) => m + 1)}
          disabled={searching}
          aria-label="Previous month"
        >
          <ChevronLeftIcon />
        </IconButton>
        <Typography variant="h3" sx={{ minWidth: 150, textAlign: "center" }}>
          {searching
            ? "All time"
            : bounds.label.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </Typography>
        <IconButton
          onClick={() => setMonthOffset((m) => Math.max(0, m - 1))}
          disabled={searching || bounds.isCurrent}
          aria-label="Next month"
        >
          <ChevronRightIcon />
        </IconButton>
      </Stack>

      <SummaryStrip
        loading={isLoading}
        items={[
          { label: "Income", value: totals.income, tone: "positive" },
          { label: "Spent", value: totals.expense, tone: "negative" },
          { label: "Net", value: totals.net, tone: "auto" },
        ]}
      />

      <TextField
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search payee or note"
        size="small"
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>
            ),
          },
        }}
      />

      {/* One line, always: chips show their value, so nothing needs a
          floating label and the row can scroll sideways without clipping. */}
      <FilterChipRow>
        <FilterChip
          label="Type"
          value={kind}
          onChange={setKind}
          options={[
            { value: "expense", label: "Expense" },
            { value: "income", label: "Income" },
            { value: "transfer", label: "Transfer" },
          ]}
        />
        <FilterChip
          label="Account"
          value={accountId}
          onChange={setAccountId}
          searchable
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
        <FilterChip
          label="Category"
          value={categoryId}
          onChange={setCategoryId}
          searchable
          options={categories
            .filter((c) => !c.parentId)
            .map((c) => ({ value: c.id, label: c.name }))}
        />
        <ScopeChip value={scope} onChange={setScope} />
      </FilterChipRow>

      <Card sx={{ overflow: "hidden" }}>
        {isLoading ? (
          <ListSkeleton rows={10} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<ReceiptLongIcon />}
            title={searching ? "Nothing matched" : "Nothing this month"}
            description={
              searching
                ? "Try a different search term, or clear the filters."
                : "Use the + button to record something."
            }
          />
        ) : desktop ? (
          <Box sx={{ overflowX: "auto" }}>
            <LedgerTable transactions={items} showOwner={scope === "household"} />
          </Box>
        ) : (
          days.map(({ day, rows, income, expense }) => {
            const d = new Date(`${day}T00:00:00`);
            return (
              <Box key={day}>
                <Stack
                  direction="row"
                  sx={{
                    px: 2,
                    py: 0.75,
                    gap: 1,
                    alignItems: "center",
                    bgcolor: "action.hover",
                    borderBottom: "1px solid",
                    borderColor: "divider",
                    // Chrome, not content: a long press here should not
                    // raise the copy callout the way it would on a row.
                    userSelect: "none",
                    WebkitTouchCallout: "none",
                  }}
                >
                  <Typography sx={{ fontWeight: 700, fontSize: "1.05rem", minWidth: 26 }}>
                    {d.getDate()}
                  </Typography>
                  <Chip
                    size="small"
                    label={d.toLocaleDateString(undefined, { weekday: "short" })}
                    sx={{ height: 20, fontSize: "0.68rem" }}
                  />
                  <Box sx={{ flex: 1 }} />
                  {income > 0 && <Money value={income} variant="caption" colored bold />}
                  {expense > 0 && <Money value={-expense} variant="caption" colored bold />}
                </Stack>
                {rows.map((t) => (
                  <LedgerRow key={t.id} transaction={t} showOwner={scope === "household"} />
                ))}
              </Box>
            );
          })
        )}
      </Card>

      {total > items.length && (
        <Typography variant="caption" color="text.secondary" sx={{ textAlign: "center" }}>
          Showing the first {items.length} of {total}. Narrow the search or filters to see more.
        </Typography>
      )}
    </Stack>
  );
}
