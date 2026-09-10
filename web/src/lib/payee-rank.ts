import type { PayeeSuggestion, TxnKind } from "./types";

/**
 * Payee suggestions, ranked for the entry being written.
 *
 * The same three bands the API ranks by (`GET /transactions/payees`): payees
 * used with both the chosen account and the chosen category, then with one of
 * them, then everything else by how often it has been used. The bands order the
 * list rather than filtering it, so a new category still offers the shops you
 * use most instead of nothing at all.
 *
 * `kind` *is* a filter: while an expense is being typed, a salary is never a
 * useful suggestion.
 */

export interface PayeeRow {
  payee: string | null;
  accountId: string | null;
  categoryId: string | null;
  kind: TxnKind;
  occurredOn: string;
}

export interface PayeeRankContext {
  accountId?: string | null;
  categoryId?: string | null;
  kind?: TxnKind | null;
}

/** 0 = account and category, 1 = one of them, 2 = neither. */
function fitOf(row: PayeeRow, context: PayeeRankContext): number {
  const account = !!context.accountId && row.accountId === context.accountId;
  const category = !!context.categoryId && row.categoryId === context.categoryId;
  if (account && category) return 0;
  return account || category ? 1 : 2;
}

export function rankPayees(
  rows: PayeeRow[],
  query: string,
  context: PayeeRankContext = {},
  limit = 8,
): PayeeSuggestion[] {
  const needle = query.trim().toLowerCase();
  const seen = new Map<
    string,
    {
      payee: string;
      uses: number;
      categoryId: string | null;
      accountId: string | null;
      kind: TxnKind;
      last: string;
      fit: number;
    }
  >();

  for (const row of rows) {
    const payee = row.payee?.trim();
    if (!payee) continue;
    if (needle && !payee.toLowerCase().includes(needle)) continue;
    if (context.kind && row.kind !== context.kind) continue;

    const fit = fitOf(row, context);
    const key = payee.toLowerCase();
    const hit = seen.get(key);
    if (!hit) {
      seen.set(key, {
        payee,
        uses: 1,
        categoryId: row.categoryId,
        accountId: row.accountId,
        kind: row.kind,
        last: row.occurredOn,
        fit,
      });
      continue;
    }
    hit.uses += 1;
    // One matching entry is enough to lift the payee: a shop fits the account
    // you last paid it from even if you have also paid it from another.
    hit.fit = Math.min(hit.fit, fit);
    // Keep whatever the most recent entry used, so picking it fills the rest in.
    if (row.occurredOn > hit.last) {
      hit.last = row.occurredOn;
      hit.categoryId = row.categoryId;
      hit.accountId = row.accountId;
      hit.kind = row.kind;
    }
  }

  return [...seen.values()]
    .sort((a, b) => a.fit - b.fit || b.uses - a.uses || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(({ last: _last, fit: _fit, ...rest }) => rest);
}
