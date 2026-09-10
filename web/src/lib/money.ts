/**
 * Money on the client is handled as integer minor-units (4 decimal places),
 * never as a JS number. `0.1 + 0.2` is famously not `0.3`, and a budgeting app
 * that drifts by a paisa per edit loses trust fast. The API speaks fixed-point
 * decimal strings; this converts at the boundary and back.
 */
const SCALE = 4;
const FACTOR = 10 ** SCALE;

/** "1234.5600" -> 12345600 */
export function parseMoney(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const str = String(value).trim();
  const negative = str.startsWith("-");
  const [whole = "0", frac = ""] = str.replace("-", "").split(".");
  const padded = (frac + "0".repeat(SCALE)).slice(0, SCALE);
  const units = Number(whole) * FACTOR + Number(padded || 0);
  return negative ? -units : units;
}

/** 12345600 -> "1234.5600" */
export function formatUnits(units: number): string {
  const negative = units < 0;
  const abs = Math.abs(Math.round(units));
  const whole = Math.floor(abs / FACTOR);
  const frac = String(abs % FACTOR).padStart(SCALE, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

const symbolCache = new Map<string, string>();

export function currencySymbol(currency: string, locale = "en-IN"): string {
  const key = `${currency}:${locale}`;
  const hit = symbolCache.get(key);
  if (hit) return hit;
  let symbol = currency;
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
    }).formatToParts(0);
    symbol = parts.find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    /* unknown currency code -- fall back to the code itself */
  }
  symbolCache.set(key, symbol);
  return symbol;
}

export interface FormatOptions {
  currency?: string;
  locale?: string;
  /** Drop the decimal part when it is .00 -- easier to scan in lists. */
  compactZeros?: boolean;
  signed?: boolean;
}

/** Formats a fixed-point API string for display. */
export function formatMoney(
  value: string | number | null | undefined,
  { currency = "INR", locale = "en-IN", compactZeros = true, signed = false }: FormatOptions = {},
): string {
  const units = typeof value === "number" ? value : parseMoney(value);
  const amount = units / FACTOR;
  const hasCents = Math.abs(units) % FACTOR !== 0;

  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: compactZeros && !hasCents ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(Math.abs(amount));
  } catch {
    formatted = `${currencySymbol(currency, locale)}${Math.abs(amount).toFixed(2)}`;
  }

  if (units < 0) return `-${formatted}`;
  if (signed && units > 0) return `+${formatted}`;
  return formatted;
}

/** Large numbers in tiles: 1.2L, 45.3K -- Indian grouping where it applies. */
export function formatCompact(
  value: string | number | null | undefined,
  { currency = "INR", locale = "en-IN" }: FormatOptions = {},
): string {
  const units = typeof value === "number" ? value : parseMoney(value);
  const amount = Math.abs(units) / FACTOR;
  const sign = units < 0 ? "-" : "";
  const symbol = currencySymbol(currency, locale);

  if (locale.endsWith("IN")) {
    if (amount >= 1e7) return `${sign}${symbol}${(amount / 1e7).toFixed(2)}Cr`;
    if (amount >= 1e5) return `${sign}${symbol}${(amount / 1e5).toFixed(2)}L`;
    if (amount >= 1e3) return `${sign}${symbol}${(amount / 1e3).toFixed(1)}K`;
  } else {
    if (amount >= 1e9) return `${sign}${symbol}${(amount / 1e9).toFixed(2)}B`;
    if (amount >= 1e6) return `${sign}${symbol}${(amount / 1e6).toFixed(2)}M`;
    if (amount >= 1e3) return `${sign}${symbol}${(amount / 1e3).toFixed(1)}K`;
  }
  return formatMoney(units, { currency, locale });
}

/**
 * Ultra-short form for chart axes, where every extra character eats plot width.
 * Drops the decimals that `formatCompact` keeps: an axis tick does not need
 * two-decimal precision, it needs to be readable.
 */
export function formatAxis(
  value: string | number | null | undefined,
  { currency = "INR", locale = "en-IN" }: FormatOptions = {},
): string {
  const units = typeof value === "number" ? value : parseMoney(value);
  const amount = Math.abs(units) / 10 ** 4;
  const sign = units < 0 ? "-" : "";
  const symbol = currencySymbol(currency, locale);
  const trim = (n: number) => (n % 1 === 0 ? n.toFixed(0) : n.toFixed(1));

  if (locale.endsWith("IN")) {
    if (amount >= 1e7) return `${sign}${symbol}${trim(amount / 1e7)}Cr`;
    if (amount >= 1e5) return `${sign}${symbol}${trim(amount / 1e5)}L`;
    if (amount >= 1e3) return `${sign}${symbol}${trim(amount / 1e3)}K`;
  } else {
    if (amount >= 1e9) return `${sign}${symbol}${trim(amount / 1e9)}B`;
    if (amount >= 1e6) return `${sign}${symbol}${trim(amount / 1e6)}M`;
    if (amount >= 1e3) return `${sign}${symbol}${trim(amount / 1e3)}K`;
  }
  return `${sign}${symbol}${Math.round(amount)}`;
}

/**
 * A one-off id for a write, so retrying it cannot duplicate the entry.
 *
 * Generated where the write starts rather than where it is sent: a retry
 * reuses the same variables, and an id minted per attempt would defeat the
 * whole point.
 */
export function newClientRef(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
