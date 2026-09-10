"use client";

import Dexie, { type EntityTable } from "dexie";
import type {
  Account, AccountGroup, Budget, Category, CompoundingFreq, InvestmentKind,
  RecurringTransaction, Transaction,
} from "../types";

/**
 * Local mode keeps the whole ledger in IndexedDB on this device. Nothing is
 * sent anywhere, which is why it is the genuinely private option -- and why
 * every aggregate the server would normally compute has to be computed here.
 */

export interface LocalTransaction {
  id: string;
  accountId: string;
  toAccountId: string | null;
  kind: Transaction["kind"];
  /** Fixed-point minor units, 4dp -- never a float. */
  amountUnits: number;
  currency: string;
  occurredOn: string;
  occurredTime: string | null;
  categoryId: string | null;
  payee: string | null;
  notes: string | null;
  receiptUrl: string | null;
  recurringId: string | null;
  createdAt: string;
  updatedAt: string;
  /** Matches the server's counter so the shape is the same in both modes. */
  version: number;
}

export interface LocalAccount
  extends Omit<
    Account,
    | "openingBalance" | "currentBalance" | "creditLimit" | "baseBalance"
    | "billed" | "unbilled" | "statementDate" | "dueDate"
    | "cycleStart" | "cycleEnd"
  > {
  openingUnits: number;
  creditLimitUnits: number | null;
}

export interface LocalBudget extends Omit<Budget, "amount" | "spent" | "transactionCount" | "categoryName" | "categoryIcon" | "categoryColor"> {
  amountUnits: number;
  archivedAt: string | null;
}

export interface LocalRecurring extends Omit<RecurringTransaction, "amount" | "accountName" | "categoryName"> {
  amountUnits: number;
}

export interface LocalGroup extends Omit<AccountGroup, "balance"> {}

export interface LocalInvestment {
  id: string;
  accountId: string | null;
  name: string;
  kind: InvestmentKind;
  currency: string;
  principalUnits: number;
  monthlyUnits: number;
  ratePercent: number;
  compounding: CompoundingFreq;
  startDate: string;
  maturityDate: string | null;
  currentValueOverrideUnits: number | null;
  notes: string | null;
  archivedAt: string | null;
  /** Matches the server's counter so the shape is the same in both modes. */
  version: number;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export class PocketFlowDb extends Dexie {
  accounts!: EntityTable<LocalAccount, "id">;
  categories!: EntityTable<Category, "id">;
  transactions!: EntityTable<LocalTransaction, "id">;
  budgets!: EntityTable<LocalBudget, "id">;
  recurring!: EntityTable<LocalRecurring, "id">;
  groups!: EntityTable<LocalGroup, "id">;
  investments!: EntityTable<LocalInvestment, "id">;
  meta!: EntityTable<MetaRow, "key">;

  constructor() {
    super("pocketflow");
    this.version(1).stores({
      accounts: "id, name, kind, archivedAt, sortOrder",
      categories: "id, parentId, name, kind, archivedAt, sortOrder",
      // Compound indexes matching the queries the transaction list runs.
      transactions:
        "id, occurredOn, accountId, toAccountId, categoryId, kind, [accountId+occurredOn], [categoryId+occurredOn]",
      budgets: "id, categoryId, period, archivedAt",
      recurring: "id, nextDueDate, archivedAt",
      groups: "id, name",
      meta: "key",
    });

    // Investments and cached FX rates arrived after the first release, so they
    // get their own version rather than mutating v1 -- existing devices upgrade
    // in place instead of losing their ledger.
    this.version(2).stores({
      investments: "id, kind, startDate, archivedAt",
    });
  }
}

let instance: PocketFlowDb | null = null;

export function localDb(): PocketFlowDb {
  instance ??= new PocketFlowDb();
  return instance;
}

export const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
