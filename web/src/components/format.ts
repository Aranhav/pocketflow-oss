/**
 * Small formatting helpers shared by the dashboard, the reports page and the
 * ledger. Deliberately dependency-free: they are string and colour maths, not
 * components.
 */

/** The grey a category falls back to when it has no colour of its own. */
export const CATEGORY_FALLBACK = "#64748B";

/**
 * Colours handed to donut slices that have no category colour, so the chart
 * and the list beside it always agree on what a slice looks like.
 */
export const SLICE_FALLBACKS = [
  "#2E6BE6", "#16A34A", "#F59E0B", "#8B5CF6",
  "#0EA5E9", "#EC4899", "#14B8A6", "#78716C",
];

import { darken, lighten } from "@mui/material/styles";

function channel(hex: string): [number, number, number] | null {
  const raw = hex.trim().replace("#", "");
  const full =
    raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw.slice(0, 6);
  if (full.length !== 6 || !/^[0-9a-f]{6}$/i.test(full)) return null;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Ink that stays readable on a solid disc of `color`.
 *
 * A tinted letter on a tinted background is a smudge in dark mode and barely
 * there in light mode, so the disc is solid and the letter picks its own
 * contrast from the colour's relative luminance (WCAG sRGB).
 */
export function readableInk(color: string): string {
  const rgb = channel(color);
  if (!rgb) return "#FFFFFF";
  return luminanceOf(rgb) > 0.42 ? "#101010" : "#FFFFFF";
}

function luminanceOf([r, g, b]: [number, number, number]): number {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/**
 * The same category colour, nudged until it can be read as small text on the
 * page background.
 *
 * A ledger shows the category as coloured text rather than a coloured disc, and
 * raw swatch colours are chosen to look good as a fill: amber on white and navy
 * on near-black are both unreadable at 13px. This keeps the hue and moves only
 * as much lightness as the background demands.
 */
export function readableText(color: string, mode: "light" | "dark"): string {
  const rgb = channel(color);
  if (!rgb) return color;
  const l = luminanceOf(rgb);
  if (mode === "dark") {
    if (l < 0.06) return lighten(color, 0.55);
    if (l < 0.16) return lighten(color, 0.35);
    return color;
  }
  if (l > 0.5) return darken(color, 0.42);
  if (l > 0.3) return darken(color, 0.22);
  return color;
}

/**
 * "2026-04" -> "Apr", or "Apr 26" with the year.
 *
 * Chart axes were printing the raw key ("04", "25-10"), which is a date only
 * to whoever wrote the query.
 */
export function monthLabel(period: string, withYear = false): string {
  const [y, m] = period.split("-");
  const year = Number(y);
  const month = Number(m);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return period;
  }
  return new Date(year, month - 1, 1).toLocaleDateString(
    undefined,
    withYear ? { month: "short", year: "2-digit" } : { month: "short" },
  );
}

/** "Today", "Tomorrow", then "Wed 12" — how a due date is actually spoken. */
export function dueLabel(iso: string): string {
  const due = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(due.getTime())) return iso;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return due.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
}
