/**
 * Credit-card statement cycles, on the device.
 *
 * The cloud mode gets these numbers from `account_card_cycle` (migration 0018);
 * this is the same rule in TypeScript, so "This device" shows the same payable
 * figure rather than falling back to a single undifferentiated balance.
 *
 * With bill day D, the statement issued on D of month M bills
 *
 *     [ D of month M-1 , D-1 of month M ]      (both ends inclusive)
 *
 * so a purchase made on the D itself is *not* on that bill -- it opens the next
 * one. Everything here is pure and works on ISO `YYYY-MM-DD` strings, which
 * compare and sort correctly as text and cannot drift a day across a timezone
 * the way `new Date("...")` can.
 */

const pad = (n: number) => String(n).padStart(2, "0");

const iso = (year: number, month: number, day: number) =>
  `${year}-${pad(month)}-${pad(day)}`;

function parts(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split("-").map(Number);
  return { year, month, day };
}

/** Length of a month, `month` being 1-12. Day 0 of the next month is the last of this one. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Shift a year/month pair by whole months, keeping the month in 1-12. */
function shiftMonth(year: number, month: number, by: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + by;
  return { year: Math.floor(total / 12), month: (((total % 12) + 12) % 12) + 1 };
}

/**
 * The `day`th of a given month, clamped to that month's length.
 *
 * A statement day of the 31st falls on the 30th in April and the 28th in a
 * non-leap February: there is no other day it could fall on, and rolling into
 * the next month would put the statement after the day it was issued.
 */
export function dayInMonth(day: number, year: number, month: number): string {
  const wanted = Math.min(Math.max(Math.trunc(day) || 1, 1), 31);
  return iso(year, month, Math.min(wanted, daysInMonth(year, month)));
}

/** The day before `date`. */
function dayBefore(date: string): string {
  const { year, month, day } = parts(date);
  const d = new Date(Date.UTC(year, month - 1, day - 1));
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * The statement most recently issued, on or before `today`.
 *
 * The comparison is against the *clamped* day: on 28 February a card that bills
 * on the 31st has already had February's statement, and comparing against a raw
 * 31 would answer January's, backdating the whole cycle by a month.
 */
export function statementDate(billDay: number, today: string): string {
  const { year, month } = parts(today);
  const thisMonth = dayInMonth(billDay, year, month);
  if (today >= thisMonth) return thisMonth;
  const prev = shiftMonth(year, month, -1);
  return dayInMonth(billDay, prev.year, prev.month);
}

/** The days a statement covers: both ends inclusive. */
export function cycleWindow(billDay: number, statement: string): { start: string; end: string } {
  const { year, month } = parts(statement);
  const prev = shiftMonth(year, month, -1);
  return { start: dayInMonth(billDay, prev.year, prev.month), end: dayBefore(statement) };
}

/**
 * The first due day strictly after the statement.
 *
 * Strictly, so a card whose due day has been clamped onto the statement day --
 * statement on 28 February, due day 30 -- asks for the money next month rather
 * than the morning it was billed.
 */
export function dueDate(dueDay: number | null | undefined, statement: string): string | null {
  if (dueDay === null || dueDay === undefined) return null;
  const { year, month } = parts(statement);
  const sameMonth = dayInMonth(dueDay, year, month);
  if (sameMonth > statement) return sameMonth;
  const next = shiftMonth(year, month, 1);
  return dayInMonth(dueDay, next.year, next.month);
}

export interface CardCycle {
  statementDate: string;
  dueDate: string | null;
  cycleStart: string;
  cycleEnd: string;
}

export function cardCycle(
  billDay: number,
  dueDay: number | null | undefined,
  today: string,
): CardCycle {
  const statement = statementDate(billDay, today);
  const { start, end } = cycleWindow(billDay, statement);
  return {
    statementDate: statement,
    dueDate: dueDate(dueDay, statement),
    cycleStart: start,
    cycleEnd: end,
  };
}

/** One account's movement, in fixed-point minor units. */
export interface LedgerEntry {
  occurredOn: string;
  deltaUnits: number;
}

/**
 * What the statement still asks for, and what has been spent since.
 *
 * Payments made after the statement are counted separately from new spend
 * rather than netted against it, so paying the bill takes `billed` to zero
 * instead of pushing `unbilled` negative -- the same reasoning as the SQL view.
 */
export function splitCardLedger(
  openingUnits: number,
  entries: LedgerEntry[],
  statement: string,
): { billedUnits: number; unbilledUnits: number } {
  let beforeStatement = 0;
  let paidSince = 0;
  let spentSince = 0;
  for (const entry of entries) {
    if (entry.occurredOn < statement) beforeStatement += entry.deltaUnits;
    else if (entry.deltaUnits > 0) paidSince += entry.deltaUnits;
    else spentSince -= entry.deltaUnits;
  }
  // A card's debt is a negative balance, so the amount payable is its negation.
  const owedAtStatement = -(openingUnits + beforeStatement);
  return {
    billedUnits: Math.max(owedAtStatement - paidSince, 0),
    unbilledUnits: spentSince,
  };
}
