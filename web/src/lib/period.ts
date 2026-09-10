/**
 * The window a screen is showing, and how to say it.
 *
 * The Activity tab has always paged through months with a header that names the
 * one you are on. The dashboard used a chip of fixed choices instead -- "This
 * month", "Last month" -- which could say what this month was but never let you
 * walk back to March. This is that paging, generalised to weeks and years, so
 * both screens can offer the same gesture.
 */

export type PeriodView = "month" | "week" | "year";

export interface Range {
  startDate: string;
  endDate: string;
}

export const PERIOD_VIEWS: { value: PeriodView; label: string; previous: string }[] = [
  { value: "month", label: "Month", previous: "vs previous month" },
  { value: "week", label: "Week", previous: "vs previous week" },
  { value: "year", label: "Year", previous: "vs previous year" },
];

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Monday of the week `date` falls in -- weeks start on Monday everywhere in the app. */
function weekStart(date: Date): Date {
  const start = new Date(date);
  start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  start.setHours(0, 0, 0, 0);
  return start;
}

/**
 * The window `offset` periods back from the one containing `today`.
 *
 * `offset` counts backwards, as it does on the Activity tab: 0 is the current
 * period, 1 the one before it.
 */
export function periodBounds(view: PeriodView, offset: number, today = new Date()): Range {
  const back = Math.max(0, Math.trunc(offset));
  if (view === "week") {
    const start = weekStart(today);
    start.setDate(start.getDate() - back * 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { startDate: iso(start), endDate: iso(end) };
  }
  if (view === "year") {
    const year = today.getFullYear() - back;
    return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
  }
  const start = new Date(today.getFullYear(), today.getMonth() - back, 1);
  const end = new Date(today.getFullYear(), today.getMonth() - back + 1, 0);
  return { startDate: iso(start), endDate: iso(end) };
}

/**
 * The window named the way a person would: "September 2026", "8 – 14 Sep 2026",
 * "2026".
 *
 * A week that runs across a month boundary names both months; one that does not
 * says the month once, because "8 Sep – 14 Sep" repeats itself.
 */
export function periodLabel(
  view: PeriodView,
  offset: number,
  locale?: string,
  today = new Date(),
): string {
  const { startDate, endDate } = periodBounds(view, offset, today);
  const from = new Date(`${startDate}T00:00:00`);
  const to = new Date(`${endDate}T00:00:00`);

  if (view === "year") return String(from.getFullYear());
  if (view === "month") {
    return from.toLocaleDateString(locale, { month: "long", year: "numeric" });
  }

  const sameMonth = from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear();
  const left = sameMonth
    ? String(from.getDate())
    : from.toLocaleDateString(locale, { day: "numeric", month: "short" });
  const right = to.toLocaleDateString(locale, { day: "numeric", month: "short" });
  return `${left} – ${right} ${to.getFullYear()}`;
}

/** What a comparison against the window before this one should be called. */
export function previousLabel(view: PeriodView): string {
  return PERIOD_VIEWS.find((v) => v.value === view)!.previous;
}

/**
 * A custom window, said the way a person would: "12 Aug – 9 Sep".
 *
 * The year is only spelt out when one of the ends is not in this one --
 * otherwise it is four characters of noise on a chip that has to stay narrow.
 */
export function rangeLabel({ startDate, endDate }: Range, locale?: string): string {
  const from = new Date(`${startDate}T00:00:00`);
  const to = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "Custom…";
  const thisYear = new Date().getFullYear();
  const withYear = from.getFullYear() !== thisYear || to.getFullYear() !== thisYear;
  const say = (d: Date) =>
    d.toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      ...(withYear ? { year: "numeric" } : {}),
    });
  return `${say(from)} – ${say(to)}`;
}

/** Far enough back to predate any ledger, out to the end of this year. */
export function allTimeRange(today = new Date()): Range {
  return { startDate: "1970-01-01", endDate: `${today.getFullYear()}-12-31` };
}
