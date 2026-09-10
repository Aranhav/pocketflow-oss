"use client";

import { cloudRepo } from "./cloud-repo";
import { localDb, newId, type LocalAccount, type LocalTransaction } from "./local/db";
import { localRepo } from "./local/lazy-repo";
import { parseMoney } from "./money";
import type { DataMode } from "./types";

export interface MigrationProgress {
  step: string;
  done: number;
  total: number;
}

export interface MigrationResult {
  accounts: number;
  categories: number;
  transactions: number;
  budgets: number;
  skipped: string[];
}

type Report = (p: MigrationProgress) => void;

/**
 * Copies this device's local ledger up to the account. Names are the join key,
 * so anything already in the cloud with the same name is reused rather than
 * duplicated.
 */
export async function migrateLocalToCloud(report: Report = () => {}): Promise<MigrationResult> {
  const db = localDb();
  const [accounts, categories, transactions, budgets] = await Promise.all([
    db.accounts.toArray(),
    db.categories.toArray(),
    db.transactions.toArray(),
    db.budgets.toArray(),
  ]);

  const skipped: string[] = [];
  const total = accounts.length + categories.length + transactions.length + budgets.length;
  let done = 0;
  const tick = (step: string) => report({ step, done: ++done, total });

  // --- accounts -----------------------------------------------------------
  const remoteAccounts = await cloudRepo.listAccounts(true);
  const accountIdByName = new Map(remoteAccounts.map((a) => [a.name.toLowerCase(), a.id]));
  const accountMap = new Map<string, string>();

  for (const a of accounts) {
    const key = a.name.toLowerCase();
    let id = accountIdByName.get(key);
    if (!id) {
      try {
        const created = await cloudRepo.createAccount({
          name: a.name,
          kind: a.kind,
          openingBalance: String(a.openingUnits / 10000),
          currency: a.currency,
          description: a.description ?? undefined,
        });
        id = created.id;
        accountIdByName.set(key, id);
      } catch (e) {
        skipped.push(`Account "${a.name}": ${(e as Error).message}`);
        tick("accounts");
        continue;
      }
    }
    accountMap.set(a.id, id);
    tick("accounts");
  }

  // --- categories (parents first so subcategories can attach) --------------
  const remoteCategories = await cloudRepo.listCategories(true);
  const catKey = (name: string, parentName?: string | null) =>
    `${(parentName ?? "").toLowerCase()}>${name.toLowerCase()}`;
  const remoteById = new Map(remoteCategories.map((c) => [c.id, c]));
  const categoryIdByKey = new Map(
    remoteCategories.map((c) => [
      catKey(c.name, c.parentId ? remoteById.get(c.parentId)?.name : null),
      c.id,
    ]),
  );
  const categoryMap = new Map<string, string>();
  const localById = new Map(categories.map((c) => [c.id, c]));
  const ordered = [...categories].sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId));

  for (const c of ordered) {
    const parentName = c.parentId ? (localById.get(c.parentId)?.name ?? null) : null;
    const key = catKey(c.name, parentName);
    let id = categoryIdByKey.get(key);
    if (!id) {
      try {
        const created = await cloudRepo.createCategory({
          name: c.name,
          kind: c.kind,
          parentId: c.parentId ? (categoryMap.get(c.parentId) ?? null) : null,
          icon: c.icon,
          color: c.color,
        });
        id = created.id;
        categoryIdByKey.set(key, id);
      } catch (e) {
        skipped.push(`Category "${c.name}": ${(e as Error).message}`);
        tick("categories");
        continue;
      }
    }
    categoryMap.set(c.id, id);
    tick("categories");
  }

  // --- transactions -------------------------------------------------------
  let moved = 0;
  for (const t of transactions) {
    const accountId = accountMap.get(t.accountId);
    if (!accountId) {
      skipped.push(`Transaction on ${t.occurredOn}: its account did not transfer`);
      tick("transactions");
      continue;
    }
    try {
      await cloudRepo.createTransaction({
        accountId,
        toAccountId: t.toAccountId ? (accountMap.get(t.toAccountId) ?? null) : null,
        kind: t.kind,
        amount: String(t.amountUnits / 10000),
        occurredOn: t.occurredOn,
        categoryId: t.categoryId ? (categoryMap.get(t.categoryId) ?? null) : null,
        payee: t.payee,
        notes: t.notes,
      });
      moved += 1;
    } catch (e) {
      skipped.push(`Transaction on ${t.occurredOn}: ${(e as Error).message}`);
    }
    tick("transactions");
  }

  // --- budgets ------------------------------------------------------------
  let budgetCount = 0;
  for (const b of budgets) {
    const categoryId = categoryMap.get(b.categoryId);
    if (!categoryId || b.archivedAt) {
      tick("budgets");
      continue;
    }
    try {
      await cloudRepo.createBudget({
        categoryId,
        amount: String(b.amountUnits / 10000),
        period: b.period,
        periodYear: b.periodYear,
        periodMonth: b.periodMonth,
      });
      budgetCount += 1;
    } catch {
      /* a matching budget already exists up there -- leave it alone */
    }
    tick("budgets");
  }

  return {
    accounts: accountMap.size,
    categories: categoryMap.size,
    transactions: moved,
    budgets: budgetCount,
    skipped,
  };
}

/**
 * Pulls the account's cloud ledger down to this device. The local store is
 * replaced wholesale -- a merge would silently double every transaction that
 * already round-tripped.
 */
export async function migrateCloudToLocal(report: Report = () => {}): Promise<MigrationResult> {
  const db = localDb();

  report({ step: "fetching", done: 0, total: 4 });
  const [accounts, categories, budgets] = await Promise.all([
    cloudRepo.listAccounts(true),
    cloudRepo.listCategories(true),
    cloudRepo.listBudgets(),
  ]);

  // Page through everything rather than trusting one big request.
  const transactions = [];
  let offset = 0;
  for (;;) {
    const page = await cloudRepo.listTransactions({ limit: 200, offset });
    transactions.push(...page.items);
    offset += page.items.length;
    report({ step: "transactions", done: transactions.length, total: page.total });
    if (transactions.length >= page.total || page.items.length === 0) break;
  }

  const localAccounts: LocalAccount[] = accounts.map((a) => ({
    id: a.id, name: a.name, kind: a.kind, version: a.version,
    openingUnits: parseMoney(a.openingBalance),
    currency: a.currency,
    description: a.description ?? null,
    creditLimitUnits: a.creditLimit ? parseMoney(a.creditLimit) : null,
    billDay: a.billDay ?? null, dueDay: a.dueDay ?? null,
    archivedAt: a.archivedAt ?? null, sortOrder: a.sortOrder,
    createdAt: a.createdAt, updatedAt: a.updatedAt,
  }));

  const localTxns: LocalTransaction[] = transactions.map((t) => ({
    id: t.id, version: t.version, accountId: t.accountId, toAccountId: t.toAccountId,
    kind: t.kind, amountUnits: parseMoney(t.amount), currency: t.currency,
    occurredOn: t.occurredOn, occurredTime: t.occurredTime, categoryId: t.categoryId,
    payee: t.payee, notes: t.notes, receiptUrl: t.receiptUrl,
    recurringId: t.recurringId, createdAt: t.createdAt, updatedAt: t.updatedAt,
  }));

  await db.transaction(
    "rw",
    [db.accounts, db.categories, db.transactions, db.budgets, db.recurring, db.groups, db.meta],
    async () => {
      await Promise.all([
        db.accounts.clear(), db.categories.clear(), db.transactions.clear(),
        db.budgets.clear(), db.recurring.clear(), db.groups.clear(),
      ]);
      await db.accounts.bulkAdd(localAccounts);
      await db.categories.bulkAdd(categories);
      await db.transactions.bulkAdd(localTxns);
      await db.budgets.bulkAdd(
        budgets.map((b) => ({
          id: b.id, version: b.version, categoryId: b.categoryId, amountUnits: parseMoney(b.amount),
          period: b.period, periodYear: b.periodYear, periodMonth: b.periodMonth,
          archivedAt: null,
        })),
      );
      await db.meta.put({ key: "seeded", value: true });
      await db.meta.put({ key: "lastSync", value: new Date().toISOString() });
    },
  );

  return {
    accounts: localAccounts.length,
    categories: categories.length,
    transactions: localTxns.length,
    budgets: budgets.length,
    skipped: [],
  };
}

export async function switchMode(
  to: DataMode,
  copyData: boolean,
  report?: Report,
): Promise<MigrationResult | null> {
  if (!copyData) {
    if (to === "local") await localRepo.listAccounts().catch(() => []);
    return null;
  }
  return to === "cloud" ? migrateLocalToCloud(report) : migrateCloudToLocal(report);
}

export async function localFootprint() {
  const db = localDb();
  const [accounts, transactions, categories] = await Promise.all([
    db.accounts.count(), db.transactions.count(), db.categories.count(),
  ]);
  return { accounts, transactions, categories };
}

export async function wipeLocal() {
  const db = localDb();
  await db.transaction(
    "rw",
    [db.accounts, db.categories, db.transactions, db.budgets, db.recurring, db.groups, db.meta],
    async () => {
      await Promise.all([
        db.accounts.clear(), db.categories.clear(), db.transactions.clear(),
        db.budgets.clear(), db.recurring.clear(), db.groups.clear(), db.meta.clear(),
      ]);
    },
  );
}
