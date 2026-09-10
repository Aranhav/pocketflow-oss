"use client";

import { formatUnits, parseMoney } from "../money";
import type {
  AccountInput, BudgetInput, CategoryInput, InvestmentInput, PayeeContext,
  RecurringInput, Repo, TransactionFilter, TransactionInput,
} from "../repo";
import type {
  Account,
  AccountGroup,
  Budget,
  Category,
  CategorySlice,
  Dashboard,
  FxRates,
  ImportPreview,
  Investment,
  InvestmentList,
  LoanSchedule,
  Paginated,
  PayeeSuggestion,
  RecurringTransaction,
  Transaction,
  TrendPoint,
  TxnKind,
  UserSettings,
} from "../types";
import { emi as calcEmi } from "../calc";
import { cardCycle, splitCardLedger, type LedgerEntry } from "../card-cycle";
import { rankPayees } from "../payee-rank";
import { localDb, newId, type LocalAccount, type LocalTransaction } from "./db";
import { projectLocal, toLocalInvestment } from "./investments";
import { seedCategories } from "./seed";

const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

/** Signed effect of a transaction on one account -- mirrors the SQL view. */
function deltaFor(txn: LocalTransaction, accountId: string): number {
  if (txn.kind === "transfer") {
    if (txn.accountId === accountId) return -txn.amountUnits;
    if (txn.toAccountId === accountId) return txn.amountUnits;
    return 0;
  }
  if (txn.accountId !== accountId) return 0;
  return txn.kind === "income" ? txn.amountUnits : -txn.amountUnits;
}

export async function ensureSeeded(currency = "INR") {
  const db = localDb();
  const seeded = await db.meta.get("seeded");
  if (seeded) return;
  await db.transaction("rw", db.categories, db.accounts, db.meta, async () => {
    await db.categories.bulkAdd(seedCategories());
    await db.accounts.add({
      id: newId(), name: "Cash", kind: "cash", openingUnits: 0, currency,
      description: null, creditLimitUnits: null, billDay: null, dueDay: null,
      archivedAt: null, sortOrder: 0, createdAt: nowIso(), updatedAt: nowIso(),
      version: 1,
    });
    await db.meta.put({ key: "seeded", value: true });
  });
}

async function balances(): Promise<Map<string, number>> {
  const db = localDb();
  const [accounts, txns] = await Promise.all([
    db.accounts.toArray(),
    db.transactions.toArray(),
  ]);
  const map = new Map<string, number>();
  for (const a of accounts) map.set(a.id, a.openingUnits);
  for (const t of txns) {
    if (t.kind === "transfer") {
      map.set(t.accountId, (map.get(t.accountId) ?? 0) - t.amountUnits);
      if (t.toAccountId) {
        map.set(t.toAccountId, (map.get(t.toAccountId) ?? 0) + t.amountUnits);
      }
    } else {
      const sign = t.kind === "income" ? 1 : -1;
      map.set(t.accountId, (map.get(t.accountId) ?? 0) + sign * t.amountUnits);
    }
  }
  return map;
}

/** Every account's dated movements, keyed by account -- what the card split reads. */
async function ledgers(): Promise<Map<string, LedgerEntry[]>> {
  const txns = await localDb().transactions.toArray();
  const map = new Map<string, LedgerEntry[]>();
  const push = (accountId: string, occurredOn: string, deltaUnits: number) => {
    const list = map.get(accountId) ?? [];
    list.push({ occurredOn, deltaUnits });
    map.set(accountId, list);
  };
  for (const t of txns) {
    if (t.kind === "transfer") {
      push(t.accountId, t.occurredOn, -t.amountUnits);
      if (t.toAccountId) push(t.toAccountId, t.occurredOn, t.amountUnits);
    } else {
      push(t.accountId, t.occurredOn, t.kind === "income" ? t.amountUnits : -t.amountUnits);
    }
  }
  return map;
}

/**
 * The statement cycle, on the same rule the server uses (`api/src/cards.rs`
 * and migration 0018): the statement day opens the next cycle, so what is
 * payable is everything dated before it.
 */
function cardFields(row: LocalAccount, entries: LedgerEntry[]) {
  if (row.kind !== "credit_card" || !row.billDay) {
    return { billed: null, unbilled: null, statementDate: null, dueDate: null, cycleStart: null, cycleEnd: null };
  }
  const cycle = cardCycle(row.billDay, row.dueDay ?? null, today());
  const split = splitCardLedger(row.openingUnits, entries, cycle.statementDate);
  return {
    billed: formatUnits(split.billedUnits),
    unbilled: formatUnits(split.unbilledUnits),
    statementDate: cycle.statementDate,
    dueDate: cycle.dueDate,
    cycleStart: cycle.cycleStart,
    cycleEnd: cycle.cycleEnd,
  };
}

function toAccount(
  row: LocalAccount,
  balance: number,
  base?: string,
  entries: LedgerEntry[] = [],
): Account {
  return {
    id: row.id, name: row.name, kind: row.kind, version: row.version,
    openingBalance: formatUnits(row.openingUnits),
    currentBalance: formatUnits(balance),
    // Device mode has no rate table, so a foreign-currency balance is reported
    // as unconvertible rather than guessed at.
    baseBalance: !base || row.currency === base ? formatUnits(balance) : null,
    ...cardFields(row, entries),
    currency: row.currency, description: row.description ?? null,
    creditLimit: row.creditLimitUnits === null ? null : formatUnits(row.creditLimitUnits),
    billDay: row.billDay ?? null, dueDay: row.dueDay ?? null,
    archivedAt: row.archivedAt ?? null, sortOrder: row.sortOrder,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

async function hydrate(rows: LocalTransaction[]): Promise<Transaction[]> {
  const db = localDb();
  const [accounts, categories] = await Promise.all([
    db.accounts.toArray(),
    db.categories.toArray(),
  ]);
  const acc = new Map(accounts.map((a) => [a.id, a]));
  const cat = new Map(categories.map((c) => [c.id, c]));

  return rows.map((t) => {
    const category = t.categoryId ? cat.get(t.categoryId) : undefined;
    const parent = category?.parentId ? cat.get(category.parentId) : undefined;
    return {
      id: t.id,
      version: t.version,
      accountId: t.accountId,
      accountName: acc.get(t.accountId)?.name ?? "Unknown",
      toAccountId: t.toAccountId,
      toAccountName: t.toAccountId ? (acc.get(t.toAccountId)?.name ?? null) : null,
      kind: t.kind,
      amount: formatUnits(t.amountUnits),
      currency: t.currency,
      occurredOn: t.occurredOn,
      occurredTime: t.occurredTime ?? null,
      categoryId: t.categoryId,
      categoryName: category?.name ?? null,
      categoryIcon: category?.icon ?? null,
      categoryColor: category?.color ?? null,
      parentCategoryName: parent?.name ?? null,
      parentCategoryColor: parent?.color ?? null,
      payee: t.payee,
      notes: t.notes,
      receiptUrl: t.receiptUrl,
      recurringId: t.recurringId,
      ownerId: "local",
      ownerName: "You",
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    };
  });
}

function monthKey(d: string) {
  return d.slice(0, 7);
}

function addMonths(date: Date, n: number): Date {
  const d = new Date(date.getTime());
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  // Clamp so the 31st does not skip a short month.
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}

function advance(from: string, freq: RecurringTransaction["frequency"], interval: number): string {
  const d = new Date(`${from}T00:00:00`);
  const n = Math.max(1, interval);
  if (freq === "daily") d.setDate(d.getDate() + n);
  else if (freq === "weekly") d.setDate(d.getDate() + 7 * n);
  else if (freq === "monthly") return addMonths(d, n).toISOString().slice(0, 10);
  else return addMonths(d, 12 * n).toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function resolveRange(range: { startDate?: string; endDate?: string; period?: string }) {
  if (range.startDate && range.endDate) return [range.startDate, range.endDate] as const;
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (range.period) {
    case "day": {
      const d = now.toISOString().slice(0, 10);
      return [d, d] as const;
    }
    case "week": {
      const start = new Date(now);
      start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)] as const;
    }
    case "year":
      return [`${y}-01-01`, `${y}-12-31`] as const;
    default: {
      const start = new Date(y, m, 1);
      const end = new Date(y, m + 1, 0);
      const iso = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      return [iso(start), iso(end)] as const;
    }
  }
}

/**
 * Where money moved, by top-level category -- the device-mode twin of the
 * server's category breakdown. `kind` picks spend or income; nothing else
 * differs between the two, so they share one pass over the ledger.
 */
async function categoryBreakdown(
  range: { startDate?: string; endDate?: string; period?: string },
  kind: "expense" | "income",
): Promise<CategorySlice[]> {
  const db = localDb();
  const [startDate, endDate] = resolveRange(range);
  const [txns, categories] = await Promise.all([
    db.transactions.toArray(), db.categories.toArray(),
  ]);
  const cat = new Map(categories.map((c) => [c.id, c]));
  const buckets = new Map<string, CategorySlice & { units: number }>();

  for (const t of txns) {
    if (t.kind !== kind) continue;
    if (t.occurredOn < startDate || t.occurredOn > endDate) continue;
    // Roll subcategories up into their parent so the chart stays readable.
    const own = t.categoryId ? cat.get(t.categoryId) : undefined;
    const top = own?.parentId ? cat.get(own.parentId) : own;
    const key = top?.id ?? "uncategorised";
    const bucket = buckets.get(key) ?? {
      categoryId: top?.id ?? null,
      categoryName: top?.name ?? "Uncategorised",
      icon: top?.icon ?? null,
      color: top?.color ?? null,
      amount: "0",
      transactionCount: 0,
      units: 0,
    };
    bucket.units += t.amountUnits;
    bucket.transactionCount += 1;
    buckets.set(key, bucket);
  }

  return [...buckets.values()]
    .sort((a, b) => b.units - a.units)
    .map(({ units, ...rest }) => ({ ...rest, amount: formatUnits(units) }));
}

export const localRepo: Repo = {
  mode: "local",

  async listAccounts(includeArchived = false) {
    const db = localDb();
    const [rows, bal, settings] = await Promise.all([
      db.accounts.toArray(),
      balances(),
      db.meta.get("settings"),
    ]);
    const base = ((settings?.value ?? {}) as UserSettings).defaultCurrency ?? "INR";
    // Only a card with a statement day needs its movements dated; everything
    // else is answered by the balance alone.
    const ledger = rows.some((r) => r.kind === "credit_card" && r.billDay)
      ? await ledgers()
      : new Map<string, LedgerEntry[]>();
    return rows
      .filter((r) => includeArchived || !r.archivedAt)
      .sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || a.sortOrder - b.sortOrder)
      .map((r) => toAccount(r, bal.get(r.id) ?? 0, base, ledger.get(r.id) ?? []));
  },

  async createAccount(input: AccountInput) {
    const db = localDb();
    const clash = await db.accounts
      .filter((a) => a.name.toLowerCase() === input.name.trim().toLowerCase())
      .first();
    if (clash) throw new Error("You already have an account with that name");

    const max = await db.accounts.toArray();
    const row: LocalAccount = {
      id: newId(),
      name: input.name.trim(),
      kind: input.kind,
      openingUnits: parseMoney(input.openingBalance ?? "0"),
      currency: (input.currency ?? "INR").toUpperCase(),
      description: input.description ?? null,
      creditLimitUnits: input.creditLimit ? parseMoney(input.creditLimit) : null,
      billDay: input.billDay ?? null,
      dueDay: input.dueDay ?? null,
      archivedAt: null,
      sortOrder: max.reduce((m, a) => Math.max(m, a.sortOrder), -1) + 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
    };
    await db.accounts.add(row);
    return toAccount(row, row.openingUnits);
  },

  async updateAccount(id, input) {
    const db = localDb();
    const row = await db.accounts.get(id);
    if (!row) throw new Error("Account not found");
    const next: LocalAccount = {
      ...row,
      name: input.name?.trim() ?? row.name,
      kind: input.kind ?? row.kind,
      openingUnits: input.openingBalance !== undefined ? parseMoney(input.openingBalance) : row.openingUnits,
      currency: input.currency?.toUpperCase() ?? row.currency,
      description: input.description !== undefined ? input.description : row.description,
      creditLimitUnits:
        input.creditLimit !== undefined
          ? input.creditLimit === null ? null : parseMoney(input.creditLimit)
          : row.creditLimitUnits,
      billDay: input.billDay !== undefined ? input.billDay : row.billDay,
      dueDay: input.dueDay !== undefined ? input.dueDay : row.dueDay,
      updatedAt: nowIso(),
      version: row.version + 1,
    };
    await db.accounts.put(next);

    // Same two routes as the server: record the difference, or move the figure
    // the balance is derived from. Kept here rather than in the dialog so both
    // modes behave identically whichever storage the app is running on.
    if (input.balance) {
      // Measured after the row above was written, so an opening balance edited
      // in the same save is already reflected and the target still lands.
      const current = (await balances()).get(id) ?? 0;
      const diff = parseMoney(input.balance.target) - current;
      if (diff !== 0) {
        if (input.balance.mode === "opening") {
          next.openingUnits += diff;
          next.updatedAt = nowIso();
          await db.accounts.put(next);
        } else {
          // Written straight to the table: an adjustment is made by the app,
          // so it is exempt from the "choose a category" rule that guards
          // entries a person types in.
          await db.transactions.add({
            id: newId(),
            version: 1,
            accountId: id,
            toAccountId: null,
            kind: diff > 0 ? "income" : "expense",
            amountUnits: Math.abs(diff),
            currency: next.currency,
            occurredOn: input.balance.occurredOn ?? new Date().toISOString().slice(0, 10),
            occurredTime: null,
            categoryId: null,
            payee: null,
            notes: input.balance.note?.trim() || "Balance adjustment",
            receiptUrl: null,
            recurringId: null,
            createdAt: nowIso(),
            updatedAt: nowIso(),
          });
        }
      }
    }

    const [bal, ledger] = await Promise.all([balances(), ledgers()]);
    return toAccount(next, bal.get(id) ?? 0, undefined, ledger.get(id) ?? []);
  },

  async archiveAccount(id) {
    await localDb().accounts.update(id, { archivedAt: nowIso() });
  },

  async restoreAccount(id) {
    const db = localDb();
    await db.accounts.update(id, { archivedAt: null });
    const row = await db.accounts.get(id);
    if (!row) throw new Error("Account not found");
    const bal = await balances();
    return toAccount(row, bal.get(id) ?? 0);
  },

  async destroyAccount(id) {
    const db = localDb();
    const used = await db.transactions
      .filter((t) => t.accountId === id || t.toAccountId === id)
      .count();
    if (used > 0) {
      throw new Error(
        `This account still has ${used} transactions. Archive it instead, or delete those transactions first.`,
      );
    }
    await db.accounts.delete(id);
  },

  async listAccountGroups() {
    const db = localDb();
    const [groups, bal] = await Promise.all([db.groups.toArray(), balances()]);
    return groups.map<AccountGroup>((g) => ({
      ...g,
      balance: formatUnits(g.accountIds.reduce((sum, id) => sum + (bal.get(id) ?? 0), 0)),
    }));
  },
  async createAccountGroup(input) {
    await localDb().groups.add({
      id: newId(), name: input.name, description: null,
      color: input.color ?? null, icon: null, accountIds: input.accountIds,
    });
  },
  async updateAccountGroup(id, input) {
    await localDb().groups.update(id, {
      name: input.name, accountIds: input.accountIds, color: input.color ?? null,
    });
  },
  async deleteAccountGroup(id) {
    await localDb().groups.delete(id);
  },

  async listCategories(includeArchived = false) {
    const rows = await localDb().categories.toArray();
    return rows
      .filter((c) => includeArchived || !c.archivedAt)
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  },

  async createCategory(input: CategoryInput) {
    const db = localDb();
    if (input.parentId) {
      const parent = await db.categories.get(input.parentId);
      if (!parent) throw new Error("Parent category not found");
      if (parent.parentId) throw new Error("A subcategory cannot have subcategories of its own");
      if (parent.kind !== input.kind) throw new Error("A subcategory must be the same type as its parent");
    }
    const row: Category = {
      id: newId(),
      version: 1,
      parentId: input.parentId ?? null,
      name: input.name.trim(),
      kind: input.kind,
      icon: input.icon ?? null,
      color: input.color ?? null,
      isSystem: false,
      archivedAt: null,
      sortOrder: 999,
    };
    await db.categories.add(row);
    return row;
  },

  async updateCategory(id, input) {
    const db = localDb();
    const row = await db.categories.get(id);
    if (!row) throw new Error("Category not found");
    const next = {
      ...row,
      name: input.name?.trim() ?? row.name,
      icon: input.icon !== undefined ? input.icon : row.icon,
      color: input.color !== undefined ? input.color : row.color,
    };
    await db.categories.put(next);
    return next;
  },

  async archiveCategory(id) {
    const db = localDb();
    const stamp = nowIso();
    await db.categories.update(id, { archivedAt: stamp });
    const children = await db.categories.filter((c) => c.parentId === id).toArray();
    await Promise.all(children.map((c) => db.categories.update(c.id, { archivedAt: stamp })));
  },

  async restoreCategory(id) {
    const db = localDb();
    await db.categories.update(id, { archivedAt: null });
    const row = await db.categories.get(id);
    if (!row) throw new Error("Category not found");
    if (row.parentId) await db.categories.update(row.parentId, { archivedAt: null });
    return row;
  },

  async listTransactions(filter: TransactionFilter): Promise<Paginated<Transaction>> {
    const db = localDb();
    const [all, categories] = await Promise.all([
      db.transactions.toArray(),
      db.categories.toArray(),
    ]);
    const childrenOf = new Set(
      filter.categoryId
        ? categories.filter((c) => c.parentId === filter.categoryId).map((c) => c.id)
        : [],
    );
    const needle = filter.search?.trim().toLowerCase();

    const matched = all.filter((t) => {
      if (filter.accountId && t.accountId !== filter.accountId && t.toAccountId !== filter.accountId) return false;
      if (filter.categoryId && t.categoryId !== filter.categoryId && !(t.categoryId && childrenOf.has(t.categoryId))) return false;
      if (filter.kind && t.kind !== filter.kind) return false;
      if (filter.startDate && t.occurredOn < filter.startDate) return false;
      if (filter.endDate && t.occurredOn > filter.endDate) return false;
      if (needle) {
        const hay = `${t.payee ?? ""} ${t.notes ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });

    // Filter, then sort, then page -- in that order, so search sees everything.
    matched.sort(
      (a, b) =>
        b.occurredOn.localeCompare(a.occurredOn) ||
        (b.occurredTime ?? "").localeCompare(a.occurredTime ?? "") ||
        b.createdAt.localeCompare(a.createdAt),
    );
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const offset = Math.max(filter.offset ?? 0, 0);
    const page = matched.slice(offset, offset + limit);

    return { items: await hydrate(page), total: matched.length, limit, offset };
  },

  async getTransaction(id) {
    const row = await localDb().transactions.get(id);
    if (!row) throw new Error("Transaction not found");
    return (await hydrate([row]))[0];
  },

  async createTransaction(input: TransactionInput) {
    const db = localDb();
    const account = await db.accounts.get(input.accountId);
    if (!account) throw new Error("Account not found");
    const row: LocalTransaction = {
      id: newId(),
      accountId: input.accountId,
      toAccountId: input.kind === "transfer" ? (input.toAccountId ?? null) : null,
      kind: input.kind,
      amountUnits: Math.abs(parseMoney(input.amount)),
      currency: account.currency,
      occurredOn: input.occurredOn,
      occurredTime: input.occurredTime ?? null,
      categoryId: input.kind === "transfer" ? null : (input.categoryId ?? null),
      payee: input.payee?.trim() || null,
      notes: input.notes?.trim() || null,
      receiptUrl: null,
      recurringId: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
    };
    if (row.amountUnits <= 0) throw new Error("Amount must be greater than zero");
    if (row.kind === "transfer" && (!row.toAccountId || row.toAccountId === row.accountId)) {
      throw new Error("Choose two different accounts for a transfer");
    }
    if (row.kind !== "transfer" && !row.categoryId) throw new Error("Choose a category");
    await db.transactions.add(row);
    return (await hydrate([row]))[0];
  },

  async updateTransaction(id, input: TransactionInput) {
    const db = localDb();
    const existing = await db.transactions.get(id);
    if (!existing) throw new Error("Transaction not found");
    const account = await db.accounts.get(input.accountId);
    if (!account) throw new Error("Account not found");
    const next: LocalTransaction = {
      ...existing,
      accountId: input.accountId,
      toAccountId: input.kind === "transfer" ? (input.toAccountId ?? null) : null,
      kind: input.kind,
      amountUnits: Math.abs(parseMoney(input.amount)),
      currency: account.currency,
      occurredOn: input.occurredOn,
      occurredTime: input.occurredTime ?? null,
      categoryId: input.kind === "transfer" ? null : (input.categoryId ?? null),
      payee: input.payee?.trim() || null,
      notes: input.notes?.trim() || null,
      updatedAt: nowIso(),
      version: existing.version + 1,
    };
    if (next.amountUnits <= 0) throw new Error("Amount must be greater than zero");
    if (next.kind === "transfer" && (!next.toAccountId || next.toAccountId === next.accountId)) {
      throw new Error("Choose two different accounts for a transfer");
    }
    if (next.kind !== "transfer" && !next.categoryId) throw new Error("Choose a category");
    await db.transactions.put(next);
    return (await hydrate([next]))[0];
  },

  async deleteTransaction(id) {
    await localDb().transactions.delete(id);
  },

  async payeeSuggestions(query: string, context: PayeeContext = {}) {
    const rows = await localDb().transactions.toArray();
    return rankPayees(rows, query, context);
  },

  async listRecurring() {
    const db = localDb();
    const [rows, accounts, categories] = await Promise.all([
      db.recurring.toArray(), db.accounts.toArray(), db.categories.toArray(),
    ]);
    const acc = new Map(accounts.map((a) => [a.id, a.name]));
    const cat = new Map(categories.map((c) => [c.id, c.name]));
    return rows
      .filter((r) => !r.archivedAt)
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
      .map<RecurringTransaction>((r) => ({
        ...r,
        amount: formatUnits(r.amountUnits),
        accountName: acc.get(r.accountId) ?? "Unknown",
        categoryName: r.categoryId ? (cat.get(r.categoryId) ?? null) : null,
      }));
  },

  async createRecurring(input: RecurringInput) {
    const db = localDb();
    const account = await db.accounts.get(input.accountId);
    if (!account) throw new Error("Account not found");
    await db.recurring.add({
      id: newId(),
      version: 1,
      accountId: input.accountId,
      toAccountId: input.kind === "transfer" ? (input.toAccountId ?? null) : null,
      kind: input.kind,
      amountUnits: Math.abs(parseMoney(input.amount)),
      currency: account.currency,
      categoryId: input.kind === "transfer" ? null : (input.categoryId ?? null),
      payee: input.payee ?? null,
      notes: input.notes ?? null,
      frequency: input.frequency,
      intervalN: input.intervalN ?? 1,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      nextDueDate: input.startDate,
      archivedAt: null,
    });
  },

  async updateRecurring(id, input) {
    const patch: Record<string, unknown> = {};
    if (input.amount !== undefined) patch.amountUnits = Math.abs(parseMoney(input.amount));
    if (input.payee !== undefined) patch.payee = input.payee;
    if (input.notes !== undefined) patch.notes = input.notes;
    if (input.endDate !== undefined) patch.endDate = input.endDate;
    await localDb().recurring.update(id, patch);
  },

  async archiveRecurring(id) {
    await localDb().recurring.update(id, { archivedAt: nowIso() });
  },

  async runRecurring() {
    const db = localDb();
    const due = (await db.recurring.toArray()).filter(
      (r) => !r.archivedAt && r.nextDueDate <= today(),
    );
    let created = 0;
    for (const rule of due) {
      let cursor = rule.nextDueDate;
      let guard = 0;
      while (cursor <= today() && (!rule.endDate || cursor <= rule.endDate) && guard < 500) {
        await db.transactions.add({
          id: newId(),
          version: 1,
          accountId: rule.accountId,
          toAccountId: rule.toAccountId,
          kind: rule.kind,
          amountUnits: rule.amountUnits,
          currency: rule.currency,
          occurredOn: cursor,
          occurredTime: null,
          categoryId: rule.categoryId,
          payee: rule.payee,
          notes: rule.notes,
          receiptUrl: null,
          recurringId: rule.id,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        });
        created += 1;
        cursor = advance(cursor, rule.frequency, rule.intervalN);
        guard += 1;
      }
      const exhausted = !!rule.endDate && cursor > rule.endDate;
      await db.recurring.update(rule.id, {
        nextDueDate: cursor,
        ...(exhausted ? { archivedAt: nowIso() } : {}),
      });
    }
    return { created };
  },

  async listBudgets(year, month) {
    const db = localDb();
    const now = new Date();
    const y = year ?? now.getFullYear();
    const m = month ?? now.getMonth() + 1;
    const [rows, categories, txns] = await Promise.all([
      db.budgets.toArray(), db.categories.toArray(), db.transactions.toArray(),
    ]);
    const cat = new Map(categories.map((c) => [c.id, c]));

    return rows
      .filter((b) => !b.archivedAt)
      .map<Budget>((b) => {
        const category = cat.get(b.categoryId);
        const version = b.version;
        const useYear = b.periodYear ?? y;
        const useMonth = b.periodMonth ?? m;
        const start = b.period === "monthly"
          ? `${useYear}-${String(useMonth).padStart(2, "0")}-01`
          : `${useYear}-01-01`;
        const end = b.period === "monthly"
          ? new Date(useYear, useMonth, 0).toISOString().slice(0, 10)
          : `${useYear}-12-31`;

        const childIds = new Set(categories.filter((c) => c.parentId === b.categoryId).map((c) => c.id));
        const hits = txns.filter(
          (t) =>
            t.kind === "expense" &&
            (t.categoryId === b.categoryId || (t.categoryId && childIds.has(t.categoryId))) &&
            t.occurredOn >= start && t.occurredOn <= end,
        );

        return {
          id: b.id,
          version,
          categoryId: b.categoryId,
          categoryName: category?.name ?? "Unknown",
          categoryIcon: category?.icon ?? null,
          categoryColor: category?.color ?? null,
          amount: formatUnits(b.amountUnits),
          period: b.period,
          periodYear: b.periodYear,
          periodMonth: b.periodMonth,
          spent: formatUnits(hits.reduce((s, t) => s + t.amountUnits, 0)),
          transactionCount: hits.length,
        };
      })
      .sort((a, b) => a.categoryName.localeCompare(b.categoryName));
  },

  async createBudget(input: BudgetInput) {
    const db = localDb();
    const category = await db.categories.get(input.categoryId);
    if (!category) throw new Error("Category not found");
    if (category.kind === "income") throw new Error("Budgets can only be set on expense categories");
    const clash = (await db.budgets.toArray()).find(
      (b) => !b.archivedAt && b.categoryId === input.categoryId &&
        b.period === (input.period ?? "monthly") &&
        (b.periodYear ?? null) === (input.periodYear ?? null) &&
        (b.periodMonth ?? null) === (input.periodMonth ?? null),
    );
    if (clash) throw new Error("A budget already exists for this category and period");
    await db.budgets.add({
      id: newId(),
      version: 1,
      categoryId: input.categoryId,
      amountUnits: parseMoney(input.amount),
      period: input.period ?? "monthly",
      periodYear: input.periodYear ?? null,
      periodMonth: input.periodMonth ?? null,
      archivedAt: null,
    });
  },

  async updateBudget(id, amount) {
    await localDb().budgets.update(id, { amountUnits: parseMoney(amount) });
  },

  async archiveBudget(id) {
    await localDb().budgets.update(id, { archivedAt: nowIso() });
  },

  async dashboard(range): Promise<Dashboard> {
    const db = localDb();
    const [startDate, endDate] = resolveRange(range);
    const [accounts, txns, bal, settingsRow] = await Promise.all([
      db.accounts.toArray(), db.transactions.toArray(), balances(), db.meta.get("settings"),
    ]);
    const baseCurrency = ((settingsRow?.value ?? {}) as UserSettings).defaultCurrency ?? "INR";

    let assets = 0;
    let liabilities = 0;
    for (const a of accounts) {
      if (a.archivedAt) continue;
      const b = bal.get(a.id) ?? 0;
      if (a.kind === "credit_card" || a.kind === "loan") liabilities -= b;
      else assets += b;
    }

    const inWindow = txns.filter((t) => t.occurredOn >= startDate && t.occurredOn <= endDate);
    // Transfers move your own money; counting them would double the totals.
    const income = inWindow.filter((t) => t.kind === "income").reduce((s, t) => s + t.amountUnits, 0);
    const expenses = inWindow.filter((t) => t.kind === "expense").reduce((s, t) => s + t.amountUnits, 0);

    // Same window, one period earlier, so device mode shows the same
    // comparison cloud mode does.
    const spanDays =
      Math.round(
        (new Date(`${endDate}T00:00:00`).getTime() -
          new Date(`${startDate}T00:00:00`).getTime()) /
          86_400_000,
      ) + 1;
    const prevEnd = new Date(`${startDate}T00:00:00`);
    prevEnd.setDate(prevEnd.getDate() - 1);
    const prevStart = new Date(prevEnd);
    prevStart.setDate(prevStart.getDate() - (spanDays - 1));
    const isoOf = (d: Date) => d.toISOString().slice(0, 10);
    const prevWindow = txns.filter(
      (t) => t.occurredOn >= isoOf(prevStart) && t.occurredOn <= isoOf(prevEnd),
    );

    const netWorthTrend = await this.balanceHistory(90);

    const recent = [...txns]
      .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, 8);

    return {
      startDate,
      endDate,
      baseCurrency,
      summary: {
        netWorth: formatUnits(assets - liabilities),
        assets: formatUnits(assets),
        liabilities: formatUnits(liabilities),
        income: formatUnits(income),
        expenses: formatUnits(expenses),
        net: formatUnits(income - expenses),
        transactionCount: inWindow.filter((t) => t.kind !== "transfer").length,
      },
      byMember: [],
      previous: {
        income: formatUnits(
          prevWindow.filter((t) => t.kind === "income").reduce((s2, t) => s2 + t.amountUnits, 0),
        ),
        expenses: formatUnits(
          prevWindow.filter((t) => t.kind === "expense").reduce((s2, t) => s2 + t.amountUnits, 0),
        ),
        startDate: isoOf(prevStart),
        endDate: isoOf(prevEnd),
      },
      netWorthTrend,
      recentTransactions: await hydrate(recent),
      expenseByCategory: await this.expenseByCategory({ startDate, endDate }),
      // Twelve months, matching the dashboard's full-year bar chart.
      trend: await this.incomeVsExpense(12),
    };
  },

  async expenseByCategory(range): Promise<CategorySlice[]> {
    return categoryBreakdown(range, "expense");
  },

  async incomeByCategory(range): Promise<CategorySlice[]> {
    return categoryBreakdown(range, "income");
  },

  async incomeVsExpense(months): Promise<TrendPoint[]> {
    const txns = await localDb().transactions.toArray();
    const now = new Date();
    const points: TrendPoint[] = [];
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const inMonth = txns.filter((t) => monthKey(t.occurredOn) === key && t.kind !== "transfer");
      points.push({
        period: key,
        income: formatUnits(inMonth.filter((t) => t.kind === "income").reduce((s, t) => s + t.amountUnits, 0)),
        expenses: formatUnits(inMonth.filter((t) => t.kind === "expense").reduce((s, t) => s + t.amountUnits, 0)),
      });
    }
    return points;
  },

  async balanceHistory(days, accountId) {
    const db = localDb();
    const [accounts, txns] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);
    const scope = accounts.filter((a) => !a.archivedAt && (!accountId || a.id === accountId));
    const opening = scope.reduce((s, a) => s + a.openingUnits, 0);
    const ids = new Set(scope.map((a) => a.id));

    const byDay = new Map<string, number>();
    for (const t of txns) {
      let delta = 0;
      for (const id of ids) delta += deltaFor(t, id);
      if (delta !== 0) byDay.set(t.occurredOn, (byDay.get(t.occurredOn) ?? 0) + delta);
    }

    const out: { day: string; balance: string }[] = [];
    const start = new Date();
    start.setDate(start.getDate() - (days - 1));
    let running = opening;
    const sortedDays = [...byDay.keys()].sort();
    // Fold in everything that happened before the window starts.
    const startIso = start.toISOString().slice(0, 10);
    for (const d of sortedDays) if (d < startIso) running += byDay.get(d) ?? 0;

    for (let i = 0; i < days; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = d.toISOString().slice(0, 10);
      running += byDay.get(iso) ?? 0;
      out.push({ day: iso, balance: formatUnits(running) });
    }
    return out;
  },

  async listInvestments(): Promise<InvestmentList> {
    const db = localDb();
    const [rows, accounts] = await Promise.all([
      db.investments.toArray(),
      db.accounts.toArray(),
    ]);
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const settings = ((await db.meta.get("settings"))?.value ?? {}) as UserSettings;
    const base = settings.defaultCurrency ?? "INR";

    const items = rows
      .filter((r) => !r.archivedAt)
      .sort((a, b) => b.startDate.localeCompare(a.startDate))
      .map((r) => {
        const projected = projectLocal(r);
        projected.accountName = r.accountId ? (names.get(r.accountId) ?? null) : null;
        return projected;
      });

    // Device mode has no live rates, so only holdings already in the base
    // currency are totalled; anything else is listed as unconverted rather
    // than folded in at a made-up rate.
    let invested = 0;
    let current = 0;
    const unconverted: string[] = [];
    for (const item of items) {
      if (item.currency === base) {
        invested += Number(item.invested);
        current += Number(item.currentValue);
        item.baseCurrentValue = item.currentValue;
      } else if (!unconverted.includes(item.currency)) {
        unconverted.push(item.currency);
      }
    }

    const gain = current - invested;
    return {
      items,
      summary: {
        invested: invested.toFixed(4),
        currentValue: current.toFixed(4),
        gain: gain.toFixed(4),
        gainPercent: invested > 0 ? ((gain / invested) * 100).toFixed(2) : null,
        baseCurrency: base,
        count: items.length,
        unconverted,
      },
    };
  },

  async createInvestment(input: InvestmentInput): Promise<Investment> {
    const db = localDb();
    const settings = ((await db.meta.get("settings"))?.value ?? {}) as UserSettings;
    const row = toLocalInvestment(newId(), input, settings.defaultCurrency ?? "INR");
    if (row.principalUnits === 0 && row.monthlyUnits === 0 && !row.currentValueOverrideUnits) {
      throw new Error("Enter a starting amount, a monthly amount, or the current value");
    }
    if (row.maturityDate && row.maturityDate < row.startDate) {
      throw new Error("Maturity cannot be before the start date");
    }
    await db.investments.add(row);
    return projectLocal(row);
  },

  async updateInvestment(id, input: InvestmentInput): Promise<Investment> {
    const db = localDb();
    const existing = await db.investments.get(id);
    if (!existing) throw new Error("Investment not found");
    const next = { ...toLocalInvestment(id, input, existing.currency), archivedAt: existing.archivedAt };
    await db.investments.put(next);
    return projectLocal(next);
  },

  async archiveInvestment(id) {
    await localDb().investments.update(id, { archivedAt: nowIso() });
  },

  async household() {
    // Device mode is a single private ledger by definition, so there is no
    // household to belong to. Saying so plainly beats a broken screen.
    return { household: null };
  },
  async createHousehold(): Promise<never> {
    throw new Error("Households need a cloud account. Switch to cloud mode in Settings.");
  },
  async inviteToHousehold(): Promise<never> {
    throw new Error("Households need a cloud account.");
  },
  async joinHousehold(): Promise<never> {
    throw new Error("Households need a cloud account.");
  },
  async leaveHousehold() {},
  async setMemberRole() {},
  async removeMember() {},

  async fxRates(): Promise<FxRates> {
    const db = localDb();
    const cached = (await db.meta.get("fxRates"))?.value as FxRates | undefined;
    const settings = ((await db.meta.get("settings"))?.value ?? {}) as UserSettings;
    return cached ?? { base: settings.defaultCurrency ?? "INR", asOf: null, rates: [] };
  },

  async refreshFxRates() {
    throw new Error("Exchange rates are refreshed in cloud mode.");
  },

  async loanSchedule(principal, ratePercent, months): Promise<LoanSchedule> {
    const p = Number(principal);
    const r = Number(ratePercent);
    const instalment = calcEmi(p, r, months);
    const i = r / 100 / 12;
    let balance = p;
    const schedule = [];
    for (let period = 1; period <= months; period++) {
      const interest = Math.round(balance * i * 100) / 100;
      let repaid = instalment - interest;
      if (period === months || repaid > balance) repaid = balance;
      balance = Math.round((balance - repaid) * 100) / 100;
      schedule.push({
        period,
        payment: (repaid + interest).toFixed(4),
        interest: interest.toFixed(4),
        principal: repaid.toFixed(4),
        balance: balance.toFixed(4),
      });
      if (balance <= 0) break;
    }
    const totalInterest = schedule.reduce((s, r2) => s + Number(r2.interest), 0);
    const totalPayable = schedule.reduce((s, r2) => s + Number(r2.payment), 0);
    return {
      emi: instalment.toFixed(4),
      totalPayable: totalPayable.toFixed(4),
      totalInterest: totalInterest.toFixed(4),
      schedule,
    };
  },

  async updateSettings(input) {
    const db = localDb();
    const current = ((await db.meta.get("settings"))?.value ?? {}) as UserSettings;
    const next = { ...current, ...input } as UserSettings;
    await db.meta.put({ key: "settings", value: next });
    return next;
  },

  async exportCsv() {
    const db = localDb();
    const [txns, accounts, categories] = await Promise.all([
      db.transactions.toArray(), db.accounts.toArray(), db.categories.toArray(),
    ]);
    const acc = new Map(accounts.map((a) => [a.id, a.name]));
    const cat = new Map(categories.map((c) => [c.id, c]));
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

    const lines = [
      "Date,Account,Category,Subcategory,Note,Amount,Income/Expense,Description",
    ];
    for (const t of [...txns].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))) {
      const own = t.categoryId ? cat.get(t.categoryId) : undefined;
      const parent = own?.parentId ? cat.get(own.parentId) : undefined;
      const kind = t.kind === "income" ? "Income" : t.kind === "expense" ? "Expense" : "Transfer-Out";
      const category = t.kind === "transfer"
        ? (t.toAccountId ? (acc.get(t.toAccountId) ?? "") : "")
        : (parent?.name ?? own?.name ?? "");
      const sub = t.kind === "transfer" ? "" : (parent ? (own?.name ?? "") : "");
      lines.push([
        t.occurredOn, acc.get(t.accountId) ?? "", category, sub,
        t.payee ?? "", formatUnits(t.amountUnits), kind, t.notes ?? "",
      ].map((v) => esc(String(v))).join(","));
    }
    return new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  },

  async previewImport(): Promise<ImportPreview> {
    throw new Error(
      "Importing runs on the server. Switch to cloud mode to import a Money Manager file.",
    );
  },
  async commitImport() {
    throw new Error("Importing runs on the server.");
  },
  async discardImport() {
    /* nothing staged locally */
  },
};
