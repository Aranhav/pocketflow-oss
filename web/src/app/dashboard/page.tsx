"use client";

import { useEffect, useMemo, useState } from "react";
import NextLink from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Grid from "@mui/material/Grid";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import { useBalanceHistory, useBudgets, useDashboard, useIncomeByCategory } from "@/hooks/queries";
import { useApp } from "@/lib/app-context";
import { formatAxis, formatMoney, parseMoney } from "@/lib/money";
import {
  allTimeRange, periodBounds, periodLabel, PERIOD_VIEWS, previousLabel, rangeLabel,
  type PeriodView, type Range,
} from "@/lib/period";
import type { ViewScope } from "@/lib/types";
import { CategoryAvatar, EmptyState, Money, SectionHeader } from "@/components/ui";
import { monthLabel } from "@/components/format";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import IconButton from "@mui/material/IconButton";
import { FormRow } from "@/components/FormRow";
import { NetWorthCard } from "@/components/NetWorthCard";
import { ComingUp } from "@/components/ComingUp";
import { ComparisonStrip } from "@/components/ComparisonStrip";
import { CategoryBreakdown } from "@/components/CategoryBreakdown";
import { ScopeChip } from "@/components/ScopeChip";
import { readViewPrefs } from "@/lib/view-prefs";
import { FilterChip } from "@/components/FilterChip";
import { LineChart } from "@/components/charts";

/** The view types, plus the two windows that are not a step in any paging. */
const ALL = "all";
const CUSTOM = "custom";

/** Survives a reload: the window you read the app in is a standing preference. */
const PERIOD_KEY = "pocketflow.dashboard.period";

const HISTORY_RANGES = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
];

/** Which window the dashboard is on: a paged view type, all time, or two dates. */
type DashboardView = PeriodView | typeof ALL | typeof CUSTOM;

const isPaged = (view: DashboardView): view is PeriodView =>
  PERIOD_VIEWS.some((v) => v.value === view);

interface Stored {
  view: DashboardView;
  offset: number;
  custom: Range | null;
}

/**
 * What was left on screen last time.
 *
 * "month:3" is March if it is June; "custom:2026-08-12:2026-09-09" is two dates.
 * The values this screen wrote before it could page -- a bare "month", and
 * "last-month" -- still mean something, so they are read rather than discarded.
 */
function readStored(raw: string | null): Stored | null {
  if (!raw) return null;
  if (raw === ALL) return { view: ALL, offset: 0, custom: null };
  if (raw === "last-month") return { view: "month", offset: 1, custom: null };
  const [head, ...rest] = raw.split(":");
  if (head === CUSTOM) {
    const [startDate, endDate] = rest;
    if (!startDate || !endDate) return null;
    return { view: CUSTOM, offset: 0, custom: { startDate, endDate } };
  }
  if (!isPaged(head as DashboardView)) return null;
  const offset = Number(rest[0] ?? 0);
  return {
    view: head as PeriodView,
    offset: Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0,
    custom: null,
  };
}

export default function DashboardPage() {
  // Starts on the default and picks the stored choice up in an effect: reading
  // localStorage while rendering would make the server's markup and the
  // browser's first paint disagree.
  const [view, setView] = useState<DashboardView>("month");
  // How many periods back from the current one, exactly as the Activity tab
  // counts them: 0 is this month, 1 is last month.
  const [offset, setOffset] = useState(0);
  const [custom, setCustom] = useState<Range | null>(null);
  const [historyDays, setHistoryDays] = useState("30");
  const [scope, setScope] = useState<ViewScope>("self");
  // Starts on "self" so the markup and the first paint agree, then picks up
  // the default chosen in Settings.
  useEffect(() => setScope(readViewPrefs().scope), []);

  // The dialog edits a draft, so backing out of it leaves the window alone.
  const [picking, setPicking] = useState<Range | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const stored = readStored(window.localStorage.getItem(PERIOD_KEY));
      if (!stored) {
        // Nothing chosen on this screen yet: open on the view from Settings.
        setView(readViewPrefs().viewType);
        return;
      }
      setView(stored.view);
      setOffset(stored.offset);
      setCustom(stored.custom);
    } catch {
      /* private mode, or storage disabled -- the default is fine */
    }
  }, []);

  const remember = (value: string) => {
    try {
      window.localStorage.setItem(PERIOD_KEY, value);
    } catch {
      /* nothing to do -- the choice simply will not outlive the session */
    }
  };

  // The window everything below is for, derived from the view type and how far
  // back it has been paged. Both repositories are asked in dates, so neither
  // has to learn a vocabulary of period names.
  const range = useMemo(() => {
    if (view === CUSTOM && custom) return custom;
    if (view === ALL) return allTimeRange();
    return periodBounds(isPaged(view) ? view : "month", offset);
  }, [view, offset, custom]);

  /** Page to another window of the same size. Never past the current one. */
  const page = (by: number) => {
    setOffset((current) => {
      const next = Math.max(0, current + by);
      if (isPaged(view)) remember(`${view}:${next}`);
      return next;
    });
  };

  const chooseView = (value: string) => {
    if (value === CUSTOM) {
      // Opens on whatever is on screen, so "custom" starts from the window you
      // are already reading rather than from nothing.
      setPickError(null);
      setPicking(custom ?? range);
      return;
    }
    if (value === ALL) {
      setView(ALL);
      setCustom(null);
      remember(ALL);
      return;
    }
    // The chip's own "clear" hands the screen back to the Settings default.
    const next = isPaged(value as DashboardView)
      ? (value as PeriodView)
      : readViewPrefs().viewType;
    // Changing the size of the step starts again at the current period: the
    // third week back is not the third month back, and pretending otherwise
    // would silently move the window somewhere nobody asked for.
    setView(next);
    setOffset(0);
    setCustom(null);
    remember(`${next}:0`);
  };

  const applyCustom = () => {
    if (!picking) return;
    const { startDate, endDate } = picking;
    if (!startDate || !endDate) {
      setPickError("Pick both a start and an end");
      return;
    }
    // Entered the wrong way round is a slip, not an error worth refusing.
    const chosen: Range =
      startDate <= endDate
        ? { startDate, endDate }
        : { startDate: endDate, endDate: startDate };
    setCustom(chosen);
    setView(CUSTOM);
    setOffset(0);
    remember(`${CUSTOM}:${chosen.startDate}:${chosen.endDate}`);
    setPicking(null);
  };

  const { data, isLoading } = useDashboard({ ...range, scope });
  const { data: incomeRows = [] } = useIncomeByCategory({ ...range, scope });
  const { data: history = [] } = useBalanceHistory(Number(historyDays));
  const { data: budgets = [] } = useBudgets();
  const { settings } = useApp();

  // The chip has to be able to say the range back, so the custom option wears
  // the dates once there are any.
  const viewOptions = useMemo(
    () => [
      ...PERIOD_VIEWS.map(({ value, label }) => ({ value, label })),
      { value: ALL, label: "All time" },
      {
        value: CUSTOM,
        label: custom ? rangeLabel(custom, settings.locale) : "Custom range…",
      },
    ],
    [custom, settings.locale],
  );

  // What the header says, and whether the arrows mean anything: all time and a
  // custom window are single windows, with nothing before or after them.
  const paged = isPaged(view);
  const heading = paged
    ? periodLabel(view, offset, settings.locale)
    : view === ALL
      ? "All time"
      : custom
        ? rangeLabel(custom, settings.locale)
        : "Custom";


  const money = (units: number) =>
    formatMoney(units, { currency: settings.defaultCurrency, locale: settings.locale });
  // Axis ticks print the full amount and get cut off at "150,..."; ₹1.5L says
  // the same thing in the width available.
  const axis = (v: number) =>
    formatAxis(Math.round(v * 10000), {
      currency: settings.defaultCurrency,
      locale: settings.locale,
    });

  /**
   * How a figure moved, in money rather than percent.
   *
   * "1888%" is what you get when last month happened to be near zero, and it
   * tells you nothing you could act on. A percentage is only added when the
   * base is at least a tenth of the current figure — otherwise the amount
   * stands on its own.
   */
  const change = (now: number, before: number, higherIsBetter: boolean) => {
    const diff = now - before;
    if (Math.abs(diff) < 10_000) return {};
    const pct =
      before !== 0 && Math.abs(before) >= Math.abs(now) * 0.1
        ? Math.round(Math.abs((diff / before) * 100))
        : null;
    const up = diff > 0;
    return {
      change: `${up ? "+" : "−"}${money(Math.abs(diff))}${pct === null ? "" : ` (${pct}%)`}`,
      changeIsGood: higherIsBetter ? up : !up,
    };
  };

  const trend = data?.trend ?? [];
  const previousNet =
    parseMoney(data?.previous.income) - parseMoney(data?.previous.expenses);
  // Nothing precedes all of history, and a hand-picked window has no natural
  // predecessor to name either.
  const footer = paged ? previousLabel(view) : undefined;

  // Nothing came in this period, so a ring of one empty slice would only take
  // up the room the spend breakdown wants.
  const hasIncome = incomeRows.some((r) => parseMoney(r.amount) > 0);

  // Only budgets that are actually under pressure are worth the space.
  const pressing = useMemo(
    () =>
      budgets
        .map((b) => ({ b, pct: parseMoney(b.amount) > 0 ? (parseMoney(b.spent) / parseMoney(b.amount)) * 100 : 0 }))
        .filter((x) => x.pct >= 70)
        .sort((a, b) => b.pct - a.pct)
        .slice(0, 4),
    [budgets],
  );

  return (
    <Stack spacing={2}>
      {/* The same gesture as the Activity tab: the window is named, and the
          arrows walk through the ones either side of it. The chip beside them
          only decides how long a step is -- month, week or year. */}
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "center", gap: 1 }}>
        <IconButton onClick={() => page(1)} disabled={!paged} aria-label="Previous period">
          <ChevronLeftIcon />
        </IconButton>
        <Typography variant="h3" sx={{ minWidth: 150, textAlign: "center" }}>
          {heading}
        </Typography>
        <IconButton
          onClick={() => page(-1)}
          // Nothing has happened yet in a period that has not started.
          disabled={!paged || offset === 0}
          aria-label="Next period"
        >
          <ChevronRightIcon />
        </IconButton>
      </Stack>

      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}
      >
        <FilterChip
          label="Month"
          value={view}
          options={viewOptions}
          onChange={chooseView}
          clearLabel="Use the default"
        />
        <ScopeChip value={scope} onChange={setScope} />
      </Stack>

      <NetWorthCard
        netWorth={data?.summary.netWorth}
        assets={data?.summary.assets}
        liabilities={data?.summary.liabilities}
        trend={data?.netWorthTrend}
        loading={isLoading}
      />

      <ComparisonStrip
        loading={isLoading}
        footer={footer}
        items={[
          {
            label: "Money in",
            value: data?.summary.income,
            tone: "positive",
            ...change(parseMoney(data?.summary.income), parseMoney(data?.previous.income), true),
          },
          {
            label: "Money out",
            value: data?.summary.expenses,
            tone: "negative",
            ...change(parseMoney(data?.summary.expenses), parseMoney(data?.previous.expenses), false),
          },
          {
            label: "Left over",
            value: data?.summary.net,
            tone: "auto",
            ...change(parseMoney(data?.summary.net), previousNet, true),
          },
        ]}
      />

      <ComingUp />

      {scope === "household" && (data?.byMember.length ?? 0) > 0 && (
        <Card>
          <CardContent>
            <SectionHeader title="Who spent what" />
            <Stack spacing={1.25}>
              {data!.byMember.map((m) => (
                <Stack key={m.userId} direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                  <CategoryAvatar label={m.name} size={32} />
                  <Typography sx={{ flex: 1, minWidth: 0 }} noWrap>{m.name}</Typography>
                  <Money value={m.income} colored signed variant="body2" />
                  <Money value={m.expenses} variant="body2" bold />
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}

      {pressing.length > 0 && (
        <Card>
          <CardContent>
            <SectionHeader
              title="Budgets under pressure"
              action={<Button component={NextLink} href="/budgets" size="small">All budgets</Button>}
            />
            <Stack spacing={1.5}>
              {pressing.map(({ b, pct }) => {
                const over = pct > 100;
                return (
                  <Box key={b.id}>
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 0.5 }}>
                      <CategoryAvatar color={b.categoryColor} label={b.categoryName} size={28} />
                      <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
                        {b.categoryName}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{ fontWeight: 700, color: over ? "negative.main" : "text.secondary" }}
                      >
                        {over ? "over by " : ""}
                        {money(Math.abs(parseMoney(b.amount) - parseMoney(b.spent)))}
                        {!over && " left"}
                      </Typography>
                    </Stack>
                    <LinearProgress
                      variant="determinate"
                      value={Math.min(pct, 100)}
                      color={over ? "error" : "warning"}
                      sx={{ height: 6, borderRadius: 3 }}
                    />
                  </Box>
                );
              })}
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* The two halves of the same period, side by side where there is room:
          what went out, and what came in to pay for it. */}
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, md: hasIncome ? 6 : 12 }}>
          <CategoryBreakdown
            title="Where it went"
            rows={data?.expenseByCategory ?? []}
            totalLabel="Total spent"
            emptyTitle="Nothing spent yet"
            emptyDescription="Add a transaction and the breakdown appears here."
            hrefFor={(id) =>
              id ? `/transactions?kind=expense&categoryId=${id}` : "/transactions?kind=expense"
            }
          />
        </Grid>

        {hasIncome && (
          <Grid size={{ xs: 12, md: 6 }}>
            <CategoryBreakdown
              title="Where it came from"
              rows={incomeRows}
              totalLabel="Total in"
              emptyTitle="Nothing came in yet"
              hrefFor={(id) =>
                id ? `/transactions?kind=income&categoryId=${id}` : "/transactions?kind=income"
              }
            />
          </Grid>
        )}
      </Grid>

      <Card>
        <CardContent>
          <SectionHeader title="Income vs spending" />
          {/* Two lines rather than twenty-four bars: over a year the question
              is which way each one is heading and whether they have crossed,
              and paired bars answer that far less directly. */}
          <LineChart
            height={280}
            xAxis={[
              {
                data: trend.map((t) => monthLabel(t.period)),
                scaleType: "point",
                // Twelve labels on a 390px screen only fit if they get out of
                // their own way.
                tickLabelStyle: { fontSize: 10 },
              },
            ]}
            yAxis={[{ width: 58, valueFormatter: axis }]}
            series={[
              {
                data: trend.map((t) => parseMoney(t.income) / 10000),
                label: "In",
                color: "#127038",
                area: true,
                showMark: false,
                valueFormatter: (v) => money((v ?? 0) * 10000),
              },
              {
                data: trend.map((t) => parseMoney(t.expenses) / 10000),
                label: "Out",
                color: "#C81E1E",
                area: true,
                showMark: false,
                valueFormatter: (v) => money((v ?? 0) * 10000),
              },
            ]}
            // The fill is there to say which line is which at a glance, not to
            // colour in the chart -- two solid washes would hide the crossing.
            sx={{ "& .MuiAreaElement-root": { opacity: 0.14 } }}
            slotProps={{
              legend: { direction: "horizontal", position: { vertical: "bottom" } },
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <SectionHeader
            title="Net worth over time"
            action={
              <FilterChip
                label="90 days"
                value={historyDays}
                options={HISTORY_RANGES}
                onChange={(v) => setHistoryDays(HISTORY_RANGES.some((r) => r.value === v) ? v : "30")}
              />
            }
          />
          {history.length === 0 ? (
            <EmptyState title="Not enough history yet" />
          ) : (
            <LineChart
              height={280}
              xAxis={[
                {
                  data: history.map((h) => new Date(`${h.day}T00:00:00`)),
                  scaleType: "time",
                  valueFormatter: (d: Date) =>
                    d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
                },
              ]}
              yAxis={[{ width: 62, valueFormatter: axis }]}
              series={[
                {
                  data: history.map((h) => parseMoney(h.balance) / 10000),
                  label: "Balance",
                  area: true,
                  showMark: false,
                  color: "#2E6BE6",
                  valueFormatter: (v) => money((v ?? 0) * 10000),
                },
              ]}
              slotProps={{ legend: { direction: "horizontal", position: { vertical: "bottom" } } }}
            />
          )}
        </CardContent>
      </Card>

      {/* Two dates and nothing else. The dialog is small on purpose: it is a
          detour off the chip, not a screen of its own. */}
      <Dialog open={!!picking} onClose={() => setPicking(null)} fullWidth maxWidth="xs">
        <DialogTitle>Choose dates</DialogTitle>
        <DialogContent dividers>
          <FormRow label="From">
            <TextField
              type="date"
              value={picking?.startDate ?? ""}
              variant="standard"
              fullWidth
              onChange={(e) =>
                setPicking((p) => (p ? { ...p, startDate: e.target.value } : p))
              }
              slotProps={{
                input: { disableUnderline: true },
                // 16px, or iOS zooms the page on focus and never zooms back.
                htmlInput: { style: { fontSize: 16 }, "aria-label": "From" },
              }}
            />
          </FormRow>
          <FormRow label="To">
            <TextField
              type="date"
              value={picking?.endDate ?? ""}
              variant="standard"
              fullWidth
              onChange={(e) => setPicking((p) => (p ? { ...p, endDate: e.target.value } : p))}
              slotProps={{
                input: { disableUnderline: true },
                htmlInput: { style: { fontSize: 16 }, "aria-label": "To" },
              }}
            />
          </FormRow>
          {pickError && (
            <Typography variant="caption" sx={{ color: "negative.main", mt: 1, display: "block" }}>
              {pickError}
            </Typography>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setPicking(null)}>Cancel</Button>
          <Button variant="contained" onClick={applyCustom}>Apply</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
