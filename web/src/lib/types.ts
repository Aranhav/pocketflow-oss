export type AccountKind =
  | "cash" | "wallet" | "bank" | "bank_checking" | "bank_savings"
  | "credit_card" | "investment" | "loan";
export type FlowKind = "income" | "expense";
export type TxnKind = "income" | "expense" | "transfer";
export type RecurFreq = "daily" | "weekly" | "monthly" | "yearly";
export type BudgetPeriod = "monthly" | "yearly";

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  openingBalance: string;
  currentBalance: string;
  /** Same balance in the base currency; null when no rate is known. */
  baseBalance: string | null;
  /** Credit cards: still owed on the last statement, and when it is due. */
  billed: string | null;
  /** Credit cards: spend since that statement, not yet demanded. */
  unbilled: string | null;
  statementDate: string | null;
  dueDate: string | null;
  /**
   * The days that statement covers, both ends inclusive: the previous statement
   * day through the day before this one. Anything dated on or after
   * `statementDate` is on the next bill, not this one.
   */
  cycleStart: string | null;
  cycleEnd: string | null;
  currency: string;
  description?: string | null;
  creditLimit?: string | null;
  billDay?: number | null;
  dueDay?: number | null;
  archivedAt?: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  /**
   * Bumped by the server on every write. Sent back with an edit so a change
   * built on a copy that has since moved on is refused rather than winning by
   * arriving last.
   */
  version: number;
}

export interface Category {
  id: string;
  parentId: string | null;
  name: string;
  kind: FlowKind;
  icon: string | null;
  color: string | null;
  isSystem: boolean;
  archivedAt: string | null;
  sortOrder: number;
  /**
   * Bumped by the server on every write. Sent back with an edit so a change
   * built on a copy that has since moved on is refused rather than winning by
   * arriving last.
   */
  version: number;
}

export interface Transaction {
  id: string;
  /** Who recorded it. Only differs from you in a household view. */
  ownerId: string;
  ownerName: string;
  accountId: string;
  accountName: string;
  toAccountId: string | null;
  toAccountName: string | null;
  kind: TxnKind;
  amount: string;
  currency: string;
  occurredOn: string;
  /** "HH:MM:SS" when the time of day is known. */
  occurredTime: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  parentCategoryName: string | null;
  /** Optional so a row built client-side before sync need not carry it. */
  parentCategoryColor?: string | null;
  payee: string | null;
  notes: string | null;
  receiptUrl: string | null;
  recurringId: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Set only on entries the app is holding until it can reach the server.
   * Never sent by the API -- it exists so the ledger can show a write that has
   * happened as far as the user is concerned but has not landed yet.
   */
  pending?: boolean;
  /**
   * Bumped by the server on every write. Sent back with an edit so a change
   * built on a copy that has since moved on is refused rather than winning by
   * arriving last.
   */
  version: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface Budget {
  id: string;
  categoryId: string;
  categoryName: string;
  categoryIcon: string | null;
  categoryColor: string | null;
  amount: string;
  period: BudgetPeriod;
  periodYear: number | null;
  periodMonth: number | null;
  spent: string;
  transactionCount: number;
  /**
   * Bumped by the server on every write. Sent back with an edit so a change
   * built on a copy that has since moved on is refused rather than winning by
   * arriving last.
   */
  version: number;
}

export interface RecurringTransaction {
  id: string;
  accountId: string;
  accountName: string;
  toAccountId: string | null;
  kind: TxnKind;
  amount: string;
  currency: string;
  categoryId: string | null;
  categoryName: string | null;
  payee: string | null;
  notes: string | null;
  frequency: RecurFreq;
  intervalN: number;
  startDate: string;
  endDate: string | null;
  nextDueDate: string;
  archivedAt: string | null;
  /**
   * Bumped by the server on every write. Sent back with an edit so a change
   * built on a copy that has since moved on is refused rather than winning by
   * arriving last.
   */
  version: number;
}

export interface AccountGroup {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  accountIds: string[];
  balance: string;
}

export interface CategorySlice {
  categoryId: string | null;
  categoryName: string;
  icon: string | null;
  color: string | null;
  amount: string;
  transactionCount: number;
}

export interface TrendPoint {
  period: string;
  income: string;
  expenses: string;
}

export interface MemberSlice {
  userId: string;
  name: string;
  income: string;
  expenses: string;
}

export interface Comparison {
  income: string;
  expenses: string;
  startDate: string;
  endDate: string;
}

export interface BalancePoint {
  day: string;
  balance: string;
}

export interface Dashboard {
  startDate: string;
  endDate: string;
  baseCurrency: string;
  summary: {
    netWorth: string;
    assets: string;
    liabilities: string;
    income: string;
    expenses: string;
    net: string;
    transactionCount: number;
  };
  recentTransactions: Transaction[];
  expenseByCategory: CategorySlice[];
  trend: TrendPoint[];
  /** Populated only in a household view. */
  byMember: MemberSlice[];
  previous: Comparison;
  netWorthTrend: BalancePoint[];
}

export interface UserSettings {
  defaultCurrency: string;
  financialPeriodStartDay: number;
  theme: "light" | "dark" | "system";
  locale: string;
  timezone: string;
  /** Preselected on a new entry. Null or absent means the first account. */
  defaultAccountId?: string | null;
}

export interface User {
  id: string;
  email: string;
  name: string;
  isEmailVerified: boolean;
  createdAt: string;
}

export interface Session {
  user: User;
  settings: UserSettings;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface StagedAccountPreview {
  name: string;
  kind: AccountKind;
  currency: string;
  group: string | null;
  billDay: number | null;
  dueDay: number | null;
  archived: boolean;
}

export interface BackupSummary {
  baseCurrency: string;
  accountCount: number;
  groupCount: number;
  categoryCount: number;
  recurringCount: number;
  accounts: StagedAccountPreview[];
  notes: string[];
}

export interface ImportPreview {
  batchId: string;
  filename: string;
  headers: string[];
  totalRows: number;
  validRows: number;
  problemRows: number;
  newAccounts: string[];
  newCategories: string[];
  dateRange: [string, string] | null;
  sample: StagedRow[];
  problems: StagedRow[];
  /** Present when the upload was Money Manager's own backup file. */
  backup: BackupSummary | null;
}

export interface StagedRow {
  line: number;
  occurredOn: string | null;
  account: string;
  toAccount: string | null;
  category: string | null;
  subcategory: string | null;
  payee: string | null;
  notes: string | null;
  amount: string | null;
  currency: string | null;
  kind: TxnKind | null;
  problem: string | null;
}

/** Where this device reads and writes its data. */
export type DataMode = "cloud" | "local";

export type InvestmentKind =
  | "fd" | "rd" | "sip" | "lumpsum" | "stock" | "mutual_fund"
  | "ppf" | "nps" | "bond" | "gold" | "other";

export type CompoundingFreq =
  | "simple" | "annual" | "half_yearly" | "quarterly" | "monthly" | "daily";

export interface Investment {
  id: string;
  accountId: string | null;
  accountName: string | null;
  name: string;
  kind: InvestmentKind;
  currency: string;
  principal: string;
  monthlyContribution: string;
  ratePercent: string;
  compounding: CompoundingFreq;
  startDate: string;
  maturityDate: string | null;
  notes: string | null;
  archivedAt: string | null;
  invested: string;
  currentValue: string;
  maturityValue: string | null;
  gain: string;
  gainPercent: string | null;
  annualisedPercent: string | null;
  isManualValue: boolean;
  daysToMaturity: number | null;
  baseCurrentValue: string | null;
  /**
   * Bumped by the server on every write. Sent back with an edit so a change
   * built on a copy that has since moved on is refused rather than winning by
   * arriving last.
   */
  version: number;
}

export interface InvestmentSummary {
  invested: string;
  currentValue: string;
  gain: string;
  gainPercent: string | null;
  baseCurrency: string;
  count: number;
  /** Currencies with no known rate, excluded from the totals above. */
  unconverted: string[];
}

export interface InvestmentList {
  items: Investment[];
  summary: InvestmentSummary;
}

export interface FxRate {
  currency: string;
  asOf: string;
  rate: string;
}

export interface FxRates {
  base: string;
  asOf: string | null;
  rates: FxRate[];
}

export interface AmortizationRow {
  period: number;
  payment: string;
  interest: string;
  principal: string;
  balance: string;
}

export interface LoanSchedule {
  emi: string;
  totalPayable: string;
  totalInterest: string;
  schedule: AmortizationRow[];
}

export type HouseholdRole = "owner" | "adult" | "child";

export interface HouseholdMember {
  userId: string;
  name: string;
  email: string;
  role: HouseholdRole;
  joinedAt: string;
}

export interface Household {
  id: string;
  name: string;
  role: HouseholdRole;
  canViewAll: boolean;
  canManage: boolean;
  members: HouseholdMember[];
}

export interface HouseholdStatus {
  household: Household | null;
}

export interface HouseholdInvite {
  code: string;
  role: HouseholdRole;
  expiresAt: string;
}

/** Whose data a screen is showing. */
export type ViewScope = "self" | "household";

export interface PayeeSuggestion {
  payee: string;
  uses: number;
  categoryId: string | null;
  accountId: string | null;
  kind: TxnKind;
}
