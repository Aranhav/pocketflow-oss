/**
 * What-if calculators.
 *
 * These run entirely on the device so a slider updates instantly and still
 * works in device mode with no connection. They mirror the server's tested
 * formulas in `api/src/finance.rs`; the server remains authoritative for
 * anything actually stored (tracked investments, loan schedules).
 */

/** Lump sum compounded `perYear` times a year. `perYear = 0` means simple interest. */
export function futureValueLumpsum(
  principal: number,
  ratePercent: number,
  years: number,
  perYear: number,
): number {
  if (principal <= 0 || years <= 0) return Math.max(principal, 0);
  const r = ratePercent / 100;
  if (r === 0) return principal;
  if (perYear === 0) return principal * (1 + r * years);
  return principal * Math.pow(1 + r / perYear, perYear * years);
}

/**
 * Monthly contributions compounded monthly, as an annuity-due: the instalment
 * is paid at the start of the month and earns that month's growth. Using an
 * ordinary annuity understates every SIP projection by one period.
 */
export function futureValueRecurring(
  monthly: number,
  ratePercent: number,
  months: number,
): number {
  if (monthly <= 0 || months <= 0) return 0;
  const i = ratePercent / 100 / 12;
  if (i === 0) return monthly * months;
  return monthly * ((Math.pow(1 + i, months) - 1) / i) * (1 + i);
}

export function emi(principal: number, ratePercent: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const i = ratePercent / 100 / 12;
  if (i === 0) return principal / months;
  const g = Math.pow(1 + i, months);
  return (principal * i * g) / (g - 1);
}

/** Monthly amount needed to reach `target` in `months`. */
export function requiredMonthly(
  target: number,
  ratePercent: number,
  months: number,
): number {
  if (target <= 0 || months <= 0) return 0;
  const i = ratePercent / 100 / 12;
  if (i === 0) return target / months;
  return target / (((Math.pow(1 + i, months) - 1) / i) * (1 + i));
}

/** Year-by-year points for charting growth. */
export function growthSeries(
  opts: {
    principal: number;
    monthly: number;
    ratePercent: number;
    years: number;
    perYear: number;
  },
): { year: number; invested: number; value: number }[] {
  const out = [];
  for (let y = 0; y <= opts.years; y++) {
    const months = y * 12;
    out.push({
      year: y,
      invested: opts.principal + opts.monthly * months,
      value:
        futureValueLumpsum(opts.principal, opts.ratePercent, y, opts.perYear) +
        futureValueRecurring(opts.monthly, opts.ratePercent, months),
    });
  }
  return out;
}

export const COMPOUNDING_PER_YEAR: Record<string, number> = {
  simple: 0,
  annual: 1,
  half_yearly: 2,
  quarterly: 4,
  monthly: 12,
  daily: 365,
};
