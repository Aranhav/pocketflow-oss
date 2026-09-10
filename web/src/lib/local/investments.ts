"use client";

import { formatUnits, parseMoney } from "../money";
import { COMPOUNDING_PER_YEAR, futureValueLumpsum, futureValueRecurring } from "../calc";
import type { Investment, InvestmentKind } from "../types";
import type { LocalInvestment } from "./db";

const FORMULA_DRIVEN: InvestmentKind[] = ["fd", "rd", "sip", "lumpsum", "ppf", "bond"];
const RECURRING: InvestmentKind[] = ["rd", "sip", "nps"];

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** Whole months only — an unpaid instalment is not invested money. */
export function monthsBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  if (b <= a) return 0;
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months -= 1;
  return Math.max(0, months);
}

export function yearsBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  if (b <= a) return 0;
  return (b - a) / 86_400_000 / 365;
}

function cagr(start: number, end: number, years: number): number | null {
  if (start <= 0 || end <= 0 || years <= 0) return null;
  return Math.round((Math.pow(end / start, 1 / years) - 1) * 100 * 100) / 100;
}

/**
 * Mirrors the server projection in `api/src/routes/investments.rs` so device
 * mode shows the same figures as cloud mode for the same inputs.
 */
export function projectLocal(row: LocalInvestment, todayIso = iso(new Date())): Investment {
  const principal = row.principalUnits / 10000;
  const monthly = row.monthlyUnits / 10000;

  const elapsedMonths = monthsBetween(row.startDate, todayIso);
  const elapsedYears = yearsBetween(row.startDate, todayIso);

  // Growth stops at maturity.
  const effectiveTo =
    row.maturityDate && todayIso > row.maturityDate ? row.maturityDate : todayIso;
  const grownMonths = monthsBetween(row.startDate, effectiveTo);
  const grownYears = yearsBetween(row.startDate, effectiveTo);

  const recurring = RECURRING.includes(row.kind) || monthly > 0;
  const formula = FORMULA_DRIVEN.includes(row.kind);
  const perYear = COMPOUNDING_PER_YEAR[row.compounding] ?? 4;

  const invested = recurring ? principal + monthly * elapsedMonths : principal;

  const override =
    row.currentValueOverrideUnits === null ? null : row.currentValueOverrideUnits / 10000;

  let currentValue: number;
  if (override !== null) currentValue = override;
  else if (!formula) currentValue = invested;
  else
    currentValue =
      futureValueLumpsum(principal, row.ratePercent, grownYears, perYear) +
      futureValueRecurring(monthly, row.ratePercent, grownMonths);

  const maturityValue = row.maturityDate
    ? futureValueLumpsum(
        principal,
        row.ratePercent,
        yearsBetween(row.startDate, row.maturityDate),
        perYear,
      ) +
      futureValueRecurring(
        monthly,
        row.ratePercent,
        monthsBetween(row.startDate, row.maturityDate),
      )
    : null;

  const gain = currentValue - invested;

  return {
    id: row.id,
    version: row.version,
    accountId: row.accountId,
    accountName: null,
    name: row.name,
    kind: row.kind,
    currency: row.currency,
    principal: formatUnits(row.principalUnits),
    monthlyContribution: formatUnits(row.monthlyUnits),
    ratePercent: String(row.ratePercent),
    compounding: row.compounding,
    startDate: row.startDate,
    maturityDate: row.maturityDate,
    notes: row.notes,
    archivedAt: row.archivedAt,
    invested: formatUnits(Math.round(invested * 10000)),
    currentValue: formatUnits(Math.round(currentValue * 10000)),
    maturityValue: maturityValue === null ? null : formatUnits(Math.round(maturityValue * 10000)),
    gain: formatUnits(Math.round(gain * 10000)),
    gainPercent: invested > 0 ? String(Math.round((gain / invested) * 10000) / 100) : null,
    // A contribution stream has no single CAGR.
    annualisedPercent: recurring ? null : (cagr(invested, currentValue, elapsedYears)?.toString() ?? null),
    isManualValue: !formula || override !== null,
    daysToMaturity: row.maturityDate
      ? Math.round(
          (new Date(`${row.maturityDate}T00:00:00`).getTime() -
            new Date(`${todayIso}T00:00:00`).getTime()) /
            86_400_000,
        )
      : null,
    baseCurrentValue: null,
  };
}

export function toLocalInvestment(
  id: string,
  input: {
    name: string;
    kind: InvestmentKind;
    accountId?: string | null;
    currency?: string | null;
    principal?: string;
    monthlyContribution?: string;
    ratePercent?: string;
    compounding?: LocalInvestment["compounding"];
    startDate: string;
    maturityDate?: string | null;
    currentValueOverride?: string | null;
    notes?: string | null;
  },
  fallbackCurrency: string,
): LocalInvestment {
  return {
    id,
    version: 1,
    accountId: input.accountId ?? null,
    name: input.name.trim(),
    kind: input.kind,
    currency: (input.currency ?? fallbackCurrency).toUpperCase(),
    principalUnits: parseMoney(input.principal ?? "0"),
    monthlyUnits: parseMoney(input.monthlyContribution ?? "0"),
    ratePercent: Number(input.ratePercent ?? "0"),
    compounding: input.compounding ?? "quarterly",
    startDate: input.startDate,
    maturityDate: input.maturityDate ?? null,
    currentValueOverrideUnits:
      input.currentValueOverride == null || input.currentValueOverride === ""
        ? null
        : parseMoney(input.currentValueOverride),
    notes: input.notes ?? null,
    archivedAt: null,
  };
}
