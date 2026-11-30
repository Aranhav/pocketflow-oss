"use client";

import { Suspense, createContext, useContext, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import ListItemButton from "@mui/material/ListItemButton";
import MenuItem from "@mui/material/MenuItem";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ArrowBackIcon from "@mui/icons-material/ArrowBackIosNew";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

import { useApp } from "@/lib/app-context";
import { captureEvent } from "@/lib/posthog";
import { currencySymbol, formatAxis, formatCompact, formatMoney } from "@/lib/money";
import {
  COMPOUNDING_PER_YEAR, emi, futureValueLumpsum, futureValueRecurring,
  growthSeries, requiredMonthly,
} from "@/lib/calc";
import { FormRow } from "@/components/FormRow";
import { Money, SectionHeader } from "@/components/ui";
import { LineChart } from "@/components/charts";

/* ------------------------------------------------------------------ pieces */

/**
 * A number you type, grouped while you read it.
 *
 * "1,20,00,000" is legible where "12000000" has to be counted digit by digit,
 * but separators appearing mid-keystroke fight the cursor — so the field is
 * grouped when it is not focused and raw while you are in it. 16px because
 * anything smaller makes iOS zoom the page on focus and never zoom back.
 */
function NumberField({
  label, value, onChange, adornment, suffix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  adornment?: string;
  suffix?: string;
}) {
  const { settings } = useApp();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  return (
    <TextField
      value={editing ? draft : value.toLocaleString(settings.locale, { maximumFractionDigits: 2 })}
      inputMode="decimal"
      variant="standard"
      fullWidth
      onFocus={() => {
        setDraft(String(value));
        setEditing(true);
      }}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/[^0-9.]/g, "");
        setDraft(cleaned);
        const n = Number(cleaned);
        if (cleaned !== "" && Number.isFinite(n)) onChange(n);
      }}
      slotProps={{
        input: {
          disableUnderline: true,
          startAdornment: adornment ? (
            <InputAdornment position="start" sx={{ mr: 0.25 }}>
              <Typography variant="body2" color="text.secondary">{adornment}</Typography>
            </InputAdornment>
          ) : undefined,
          endAdornment: suffix ? (
            <InputAdornment position="end" sx={{ ml: 0.5 }}>
              <Typography variant="caption" color="text.secondary" noWrap>{suffix}</Typography>
            </InputAdornment>
          ) : undefined,
        },
        htmlInput: {
          style: { textAlign: "right", fontWeight: 600, fontSize: 16 },
          "aria-label": label,
        },
      }}
    />
  );
}

/**
 * Label on the left, the figure on the right, and the dial underneath it.
 *
 * A calculator is not a form you fill in — it is a set of assumptions you nudge
 * while watching one number move, and typing a rate three times to see what 8,
 * 9 and 10 percent do is work the thumb should be doing. The field stays, for
 * the times you know the exact figure.
 */
/** Reports that the open calculator was used (deduped per calculator by the provider). */
const CalculatorUsedContext = createContext<() => void>(() => {});

function NumberRow({
  min, max, step, format, ...field
}: React.ComponentProps<typeof NumberField> & {
  min: number;
  max: number;
  step: number;
  /** What the drag bubble says: "₹12.5L", "8.5%", "20y". */
  format?: (v: number) => string;
}) {
  const reportUsed = useContext(CalculatorUsedContext);
  return (
    <Box sx={{ borderBottom: "1px solid", borderColor: "divider", pb: 0.25 }}>
      <FormRow label={field.label} divider={false}>
        <NumberField {...field} />
      </FormRow>
      <Slider
        // The slider covers the sensible range; a figure typed past its end is
        // still honoured, the thumb simply sits at the end.
        value={Math.min(Math.max(field.value, min), max)}
        min={min}
        max={max}
        step={step}
        onChange={(_, v) => {
          // MUI sliders fire no native change event, so the form-level listener never
          // sees a drag. Reports which calculator only, never the value.
          reportUsed();
          field.onChange(v as number);
        }}
        // The drag bubble prints the figure being set.
        className="ph-no-capture"
        valueLabelDisplay="auto"
        valueLabelFormat={format}
        aria-label={field.label}
        size="small"
        sx={{ mt: -1.25, py: 1 }}
      />
    </Box>
  );
}

/** Supporting figures: small enough for a crore, still clearly readable. */
const FIGURE = { fontSize: { xs: "0.9375rem", sm: "1rem" } } as const;

/**
 * The answer, stated once and large, above everything that produced it.
 *
 * Three equal-weight figures made you hunt for the one you came for; the
 * headline is what people actually want, so it leads and the parts support it.
 */
function Hero({
  headline, headlineValue, parts,
}: {
  headline: string;
  headlineValue: number;
  parts: { label: string; value: number; colored?: boolean }[];
}) {
  return (
    // Everything derived from what was typed is blocked from session recordings.
    <Card className="ph-no-capture">
      <CardContent sx={{ py: 2, "&:last-child": { pb: 2 } }}>
        <Typography variant="caption" color="text.secondary">{headline}</Typography>
        <Box sx={{ mt: 0.25, mb: 1.5 }}>
          <Money
            value={Math.round(headlineValue * 10000)}
            variant="h1"
            bold
            sx={{
              // A crore is five characters longer than a lakh; a fixed h1
              // simply overflowed. Scaling with the viewport keeps it on
              // one line.
              fontSize: "clamp(1.5rem, 8vw, 2rem)",
              display: "block",
            }}
          />
        </Box>
        {/* Auto-fit rather than fixed thirds: at a crore three columns ran
            into each other, and two rows of exact figures beat one row of
            overlapping ones. */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
            gap: 1.5,
          }}
        >
          {parts.map((p) => (
            <Box key={p.label} sx={{ minWidth: 0 }}>
              <Typography variant="caption" color="text.secondary" noWrap>{p.label}</Typography>
              <Box>
                <Money value={Math.round(p.value * 10000)} bold colored={p.colored} sx={FIGURE} />
              </Box>
            </Box>
          ))}
        </Box>
      </CardContent>
    </Card>
  );
}

/** The answer restated in words, because a figure alone is not an explanation. */
function Meaning({ lines }: { lines: [string, string] }) {
  return (
    <Box className="ph-no-capture" sx={{ px: { xs: 1.5, sm: 0 } }}>
      <Typography variant="h3" sx={{ mb: 0.5 }}>What this means</Typography>
      <Typography variant="body2" color="text.secondary">
        {lines[0]}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {lines[1]}
      </Typography>
    </Box>
  );
}

function Inputs({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardContent sx={{ py: 0.5, "&:last-child": { pb: 0.5 } }}>{children}</CardContent>
    </Card>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="ph-no-capture">
      <CardContent>
        <SectionHeader title={title} />
        {children}
      </CardContent>
    </Card>
  );
}

function GrowthChart({
  principal, monthly, rate, years, perYear,
}: {
  principal: number; monthly: number; rate: number; years: number; perYear: number;
}) {
  const { settings } = useApp();
  const series = useMemo(
    () => growthSeries({ principal, monthly, ratePercent: rate, years, perYear }),
    [principal, monthly, rate, years, perYear],
  );
  return (
    <LineChart
      height={240}
      xAxis={[{ data: series.map((p) => p.year), label: "Years", scaleType: "point" }]}
      yAxis={[{
        width: 62,
        valueFormatter: (v: number) =>
          formatAxis(Math.round(v * 10000), {
            currency: settings.defaultCurrency, locale: settings.locale,
          }),
      }]}
      series={[
        { data: series.map((p) => p.invested), label: "Put in", color: "#94A3B8", showMark: false },
        { data: series.map((p) => p.value), label: "Worth", color: "#2E6BE6", area: true, showMark: false },
      ]}
      slotProps={{ legend: { direction: "horizontal", position: { vertical: "bottom" } } }}
    />
  );
}

/** Everything a calculator needs to say a number out loud. */
function useMoney() {
  const { settings } = useApp();
  const opts = { currency: settings.defaultCurrency, locale: settings.locale };
  return {
    symbol: currencySymbol(settings.defaultCurrency, settings.locale),
    money: (v: number) => formatMoney(Math.round(v * 10000), opts),
    // For a drag bubble, where "₹1,20,00,000" is wider than the thumb it
    // belongs to.
    compact: (v: number) => formatCompact(Math.round(v * 10000), opts),
  };
}

/** Percentages and spans say themselves; only money needs shortening. */
const pct = (v: number) => `${v}%`;
const yrs = (v: number) => `${v}y`;
const mos = (v: number) => `${v}m`;

/* ------------------------------------------------------------- calculators */

function SipCalculator() {
  const { symbol, money, compact } = useMoney();
  const [monthly, setMonthly] = useState(10000);
  const [rate, setRate] = useState(12);
  const [years, setYears] = useState(10);

  const value = futureValueRecurring(monthly, rate, years * 12);
  const invested = monthly * years * 12;

  return (
    <>
      <Hero
        headline="Worth at the end"
        headlineValue={value}
        parts={[
          { label: "You put in", value: invested },
          { label: "Gain", value: value - invested, colored: true },
        ]}
      />
      <Inputs>
        <NumberRow
          label="Every month" value={monthly} onChange={setMonthly} adornment={symbol}
          min={500} max={200000} step={500} format={compact}
        />
        <NumberRow
          label="Return" value={rate} onChange={setRate} suffix="% a year"
          min={1} max={30} step={0.5} format={pct}
        />
        <NumberRow
          label="For" value={years} onChange={setYears} suffix="years"
          min={1} max={40} step={1} format={yrs}
        />
      </Inputs>
      <Meaning
        lines={[
          `Paying in ${money(monthly)} a month for ${years} years puts ${money(invested)} of your own money to work.`,
          `Growing at ${rate}% a year, that could be worth about ${money(value)} — ${money(value - invested)} more than you paid in.`,
        ]}
      />
      <ChartCard title="How it grows">
        <GrowthChart principal={0} monthly={monthly} rate={rate} years={years} perYear={12} />
      </ChartCard>
      <Typography variant="caption" color="text.secondary" sx={{ px: { xs: 1.5, sm: 0 } }}>
        Assumes the instalment is paid at the start of each month, which is how
        SIPs actually run — an end-of-month assumption understates the total.
      </Typography>
    </>
  );
}

const COMPOUNDING_LABEL: Record<string, string> = {
  quarterly: "quarterly",
  annual: "yearly",
  half_yearly: "half-yearly",
  monthly: "monthly",
  simple: "as simple interest",
};

function DepositCalculator() {
  const { symbol, money, compact } = useMoney();
  const [amount, setAmount] = useState(100000);
  const [rate, setRate] = useState(7);
  const [years, setYears] = useState(5);
  const [freq, setFreq] = useState("quarterly");

  const perYear = COMPOUNDING_PER_YEAR[freq] ?? 4;
  const value = futureValueLumpsum(amount, rate, years, perYear);

  return (
    <>
      <Hero
        headline="Worth at maturity"
        headlineValue={value}
        parts={[
          { label: "You put in", value: amount },
          { label: "Interest", value: value - amount, colored: true },
        ]}
      />
      <Inputs>
        <NumberRow
          label="Deposit" value={amount} onChange={setAmount} adornment={symbol}
          min={1000} max={10000000} step={1000} format={compact}
        />
        <NumberRow
          label="Rate" value={rate} onChange={setRate} suffix="% a year"
          min={1} max={15} step={0.05} format={pct}
        />
        <NumberRow
          label="For" value={years} onChange={setYears} suffix="years"
          min={1} max={30} step={1} format={yrs}
        />
        <FormRow label="Compounded">
          <TextField
            select
            fullWidth
            variant="standard"
            value={freq}
            onChange={(e) => setFreq(e.target.value)}
            slotProps={{
              input: { disableUnderline: true },
              htmlInput: { style: { fontSize: 16 }, "aria-label": "Compounded" },
            }}
          >
            <MenuItem value="quarterly">Quarterly</MenuItem>
            <MenuItem value="annual">Yearly</MenuItem>
            <MenuItem value="half_yearly">Half-yearly</MenuItem>
            <MenuItem value="monthly">Monthly</MenuItem>
            <MenuItem value="simple">Simple interest</MenuItem>
          </TextField>
        </FormRow>
      </Inputs>
      <Meaning
        lines={[
          `Locking ${money(amount)} away for ${years} years at ${rate}% a year, compounded ${COMPOUNDING_LABEL[freq] ?? freq}.`,
          `It matures at about ${money(value)}, so the bank pays you ${money(value - amount)} for the wait.`,
        ]}
      />
      <ChartCard title="How it grows">
        <GrowthChart principal={amount} monthly={0} rate={rate} years={years} perYear={perYear} />
      </ChartCard>
    </>
  );
}

function RecurringDepositCalculator() {
  const { symbol, money, compact } = useMoney();
  const [monthly, setMonthly] = useState(5000);
  const [rate, setRate] = useState(7);
  const [months, setMonths] = useState(60);

  const value = futureValueRecurring(monthly, rate, months);
  const invested = monthly * months;

  return (
    <>
      <Hero
        headline="Worth at maturity"
        headlineValue={value}
        parts={[
          { label: "You put in", value: invested },
          { label: "Interest", value: value - invested, colored: true },
        ]}
      />
      <Inputs>
        <NumberRow
          label="Every month" value={monthly} onChange={setMonthly} adornment={symbol}
          min={500} max={100000} step={500} format={compact}
        />
        <NumberRow
          label="Rate" value={rate} onChange={setRate} suffix="% a year"
          min={1} max={15} step={0.05} format={pct}
        />
        <NumberRow
          label="For" value={months} onChange={setMonths} suffix="months"
          min={6} max={240} step={6} format={mos}
        />
      </Inputs>
      <Meaning
        lines={[
          `Paying in ${money(monthly)} a month for ${months} months hands over ${money(invested)} in all.`,
          `At ${rate}% a year it matures at about ${money(value)}, which is ${money(value - invested)} of interest.`,
        ]}
      />
      <ChartCard title="How it grows">
        <GrowthChart
          principal={0}
          monthly={monthly}
          rate={rate}
          years={Math.max(1, Math.round(months / 12))}
          perYear={12}
        />
      </ChartCard>
    </>
  );
}

function LoanCalculator() {
  const { settings } = useApp();
  const { symbol, money, compact } = useMoney();
  const [amount, setAmount] = useState(2500000);
  const [rate, setRate] = useState(8.5);
  const [years, setYears] = useState(20);
  const [showSchedule, setShowSchedule] = useState(false);

  const months = Math.max(1, Math.round(years * 12));
  const instalment = emi(amount, rate, months);
  const totalPaid = instalment * months;
  const interest = totalPaid - amount;

  // Derived here rather than fetched, so typing stays instant and it still
  // works with no connection.
  const schedule = useMemo(() => {
    const i = rate / 100 / 12;
    let balance = amount;
    const rows: { period: number; interest: number; principal: number; balance: number }[] = [];
    for (let period = 1; period <= months; period++) {
      const owed = balance * i;
      let repaid = instalment - owed;
      if (period === months || repaid > balance) repaid = balance;
      balance = Math.max(0, balance - repaid);
      rows.push({ period, interest: owed, principal: repaid, balance });
    }
    return rows;
  }, [amount, rate, months, instalment]);

  // A yearly view: 240 monthly rows is unreadable.
  const yearly = useMemo(() => {
    const out: { year: number; interest: number; principal: number; balance: number }[] = [];
    for (let y = 0; y * 12 < schedule.length; y++) {
      const slice = schedule.slice(y * 12, y * 12 + 12);
      if (!slice.length) break;
      out.push({
        year: y + 1,
        interest: slice.reduce((s, r) => s + r.interest, 0),
        principal: slice.reduce((s, r) => s + r.principal, 0),
        balance: slice[slice.length - 1].balance,
      });
    }
    return out;
  }, [schedule]);

  return (
    <>
      <Hero
        headline="Every month"
        headlineValue={instalment}
        parts={[
          { label: "Borrowed", value: amount },
          { label: "Interest", value: interest },
          { label: "Total repaid", value: totalPaid },
        ]}
      />
      <Inputs>
        <NumberRow
          label="Loan" value={amount} onChange={setAmount} adornment={symbol}
          min={50000} max={50000000} step={50000} format={compact}
        />
        <NumberRow
          label="Rate" value={rate} onChange={setRate} suffix="% a year"
          min={1} max={25} step={0.05} format={pct}
        />
        <NumberRow
          label="Over" value={years} onChange={setYears} suffix="years"
          min={1} max={30} step={1} format={yrs}
        />
      </Inputs>
      <Meaning
        lines={[
          `Borrowing ${money(amount)} over ${years} years at ${rate}% costs ${money(instalment)} every month.`,
          `You hand back ${money(totalPaid)} in all — ${money(interest)} of it interest, or ${
            amount > 0 ? Math.round((interest / amount) * 100) : 0
          }% on top of what you borrowed.`,
        ]}
      />
      <ChartCard title="What you still owe">
        <LineChart
          height={240}
          xAxis={[{ data: yearly.map((r) => r.year), label: "Years", scaleType: "point" }]}
          yAxis={[{
            width: 62,
            valueFormatter: (v: number) =>
              formatAxis(Math.round(v * 10000), {
                currency: settings.defaultCurrency, locale: settings.locale,
              }),
          }]}
          series={[
            {
              data: yearly.map((r) => r.balance),
              label: "Still owed",
              color: "#DC2626",
              area: true,
              showMark: false,
              valueFormatter: (v) => money(v ?? 0),
            },
          ]}
          slotProps={{ legend: { direction: "horizontal", position: { vertical: "bottom" } } }}
        />
        <Button onClick={() => setShowSchedule((v) => !v)} size="small">
          {showSchedule ? "Hide" : "Show"} year-by-year breakdown
        </Button>
        <Collapse in={showSchedule}>
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Year</TableCell>
                  <TableCell align="right">Principal</TableCell>
                  <TableCell align="right">Interest</TableCell>
                  <TableCell align="right">Still owed</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {yearly.map((r) => (
                  <TableRow key={r.year}>
                    <TableCell>{r.year}</TableCell>
                    <TableCell align="right">{money(r.principal)}</TableCell>
                    <TableCell align="right">{money(r.interest)}</TableCell>
                    <TableCell align="right">{money(r.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        </Collapse>
      </ChartCard>
    </>
  );
}

function GoalCalculator() {
  const { symbol, money, compact } = useMoney();
  const [target, setTarget] = useState(1000000);
  const [rate, setRate] = useState(12);
  const [years, setYears] = useState(5);

  const monthly = requiredMonthly(target, rate, years * 12);
  const invested = monthly * years * 12;

  return (
    <>
      <Hero
        headline="Save every month"
        headlineValue={monthly}
        parts={[
          { label: "Target", value: target },
          { label: "You put in", value: invested },
          { label: "Growth does", value: target - invested, colored: true },
        ]}
      />
      <Inputs>
        <NumberRow
          label="I want" value={target} onChange={setTarget} adornment={symbol}
          min={50000} max={100000000} step={50000} format={compact}
        />
        <NumberRow
          label="Return" value={rate} onChange={setRate} suffix="% a year"
          min={1} max={30} step={0.5} format={pct}
        />
        <NumberRow
          label="In" value={years} onChange={setYears} suffix="years"
          min={1} max={40} step={1} format={yrs}
        />
      </Inputs>
      <Meaning
        lines={[
          `To have ${money(target)} in ${years} years you need to put aside ${money(monthly)} a month.`,
          `That is ${money(invested)} out of your own pocket; growth at ${rate}% a year is expected to find the other ${money(target - invested)}.`,
        ]}
      />
      <ChartCard title="How it grows">
        <GrowthChart principal={0} monthly={monthly} rate={rate} years={years} perYear={12} />
      </ChartCard>
    </>
  );
}

/* -------------------------------------------------------------------- page */

const TOOLS = [
  {
    value: "sip",
    name: "SIP",
    blurb: "What investing the same amount every month could grow into.",
    node: <SipCalculator />,
  },
  {
    value: "fd",
    name: "Fixed deposit",
    blurb: "What a one-off deposit is worth when it matures.",
    node: <DepositCalculator />,
  },
  {
    value: "rd",
    name: "Recurring deposit",
    blurb: "What paying a fixed amount in each month returns.",
    node: <RecurringDepositCalculator />,
  },
  {
    value: "loan",
    name: "Loan / EMI",
    blurb: "The monthly payment on a loan, and what it costs in total.",
    node: <LoanCalculator />,
  },
  {
    value: "goal",
    name: "Goal",
    blurb: "What to set aside each month to reach an amount by a date.",
    node: <GoalCalculator />,
  },
];

/**
 * A list of questions, then one screen per answer.
 *
 * Five chips across the top made you read every label before you could start,
 * and then buried the answer under the dials that produced it. A plain list
 * says what each calculator is for in words; opening one puts the figure you
 * came for at the top of its own screen, where it belongs.
 */
function Calculators({ toolValue }: { toolValue: string | null }) {
  const router = useRouter();
  const tool = TOOLS.find((t) => t.value === toolValue);
  const usedTools = useRef(new Set<string>());
  const reportUsed = () => {
    if (!tool || usedTools.current.has(tool.value)) return;
    usedTools.current.add(tool.value);
    captureEvent("calculator_used", { calculator: tool.value });
  };

  // The choice lives in the URL, so the back gesture leaves the calculator
  // rather than the app, and a link to one can be shared.
  const open = (value: string) => router.push(`/calculators?tool=${value}`);
  const close = () => {
    if (typeof window !== "undefined" && window.history.length > 1) router.back();
    else router.replace("/calculators");
  };

  if (tool) {
    return (
      <Stack
        spacing={1.5}
        // Input and slider changes bubble up here. Only which calculator is reported,
        // once per page view; never a figure.
        onChange={reportUsed}
      >
        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", px: { xs: 0.5, sm: 0 } }}>
          <IconButton onClick={close} aria-label="Back to calculators" edge="start">
            <ArrowBackIcon fontSize="small" />
          </IconButton>
          <Typography variant="h2" sx={{ minWidth: 0 }} noWrap>{tool.name}</Typography>
        </Stack>
        <CalculatorUsedContext.Provider value={reportUsed}>{tool.node}</CalculatorUsedContext.Provider>
        <Typography variant="caption" color="text.secondary" sx={{ px: { xs: 1.5, sm: 0 }, pb: 1 }}>
          These are projections, not promises — returns are assumed steady and
          tax is not deducted. Real markets do neither.
        </Typography>
      </Stack>
    );
  }

  return (
    <Stack spacing={1.5}>
      {/* An actual heading, not just the app bar's title: signed out the bar
          says "PocketFlow", and a crawler wants to be told what this page is. */}
      <Typography variant="h2" component="h1" sx={{ px: { xs: 1.5, sm: 0 } }}>
        Calculators
      </Typography>

      {/* Plain prose, above the list: it is the only thing on this page a
          search engine can read, since every figure below it is computed in
          the browser. Two sentences, no pitch. */}
      <Typography
        component="p"
        variant="body2"
        color="text.secondary"
        sx={{ px: { xs: 1.5, sm: 0 } }}
      >
        Five calculators for the questions money usually raises: what a monthly SIP
        could grow into, what a fixed or recurring deposit matures at, what a loan
        costs each month, and how much to set aside to reach an amount by a date.
        Every figure is worked out on your device as you change the numbers — nothing
        is sent anywhere, and you do not need an account to use them.
      </Typography>

      <Card sx={{ overflow: "hidden" }}>
        {TOOLS.map((t, i) => (
          <ListItemButton
            key={t.value}
            onClick={() => open(t.value)}
            sx={{
              gap: 1.5,
              minHeight: 64,
              py: 1.25,
              borderTop: i === 0 ? "none" : "1px solid",
              borderColor: "divider",
            }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600 }} noWrap>{t.name}</Typography>
              <Typography variant="body2" color="text.secondary" noWrap>
                {t.blurb}
              </Typography>
            </Box>
            <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled" }} />
          </ListItemButton>
        ))}
      </Card>

      <Typography variant="caption" color="text.secondary" sx={{ px: { xs: 1.5, sm: 0 } }}>
        These are projections, not promises — returns are assumed steady and tax
        is not deducted. Real markets do neither.
      </Typography>
    </Stack>
  );
}

/** Reads the chosen calculator from the URL, which a prerender cannot know. */
function CalculatorsFromUrl() {
  const params = useSearchParams();
  return <Calculators toolValue={params.get("tool")} />;
}

export default function CalculatorsPage() {
  // useSearchParams needs a boundary to suspend against during prerender, and
  // whatever the fallback renders is what ends up in the server HTML. It is the
  // list, not null: that is the page a crawler (or anyone without JavaScript)
  // should read, and a link straight to one calculator swaps it on the client.
  return (
    <Suspense fallback={<Calculators toolValue={null} />}>
      <CalculatorsFromUrl />
    </Suspense>
  );
}
