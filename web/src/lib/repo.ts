import type {
  Account, AccountGroup, Budget, Category, Dashboard, FxRates, ImportPreview,
  Investment, InvestmentKind, InvestmentList, LoanSchedule, Paginated,
  RecurringTransaction, Transaction, TrendPoint, CategorySlice, UserSettings,
  CompoundingFreq, Household, HouseholdInvite, HouseholdRole, HouseholdStatus,
  PayeeSuggestion, ViewScope,
} from "./types";

export interface TransactionFilter {
  scope?: ViewScope;
  accountId?: string;
  categoryId?: string;
  kind?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

/**
 * A correction to an account's balance, applied as part of saving the account.
 *
 * "adjustment" records the difference as a dated entry, so the ledger explains
 * why the balance moved. "opening" shifts the opening figure instead, which
 * restates every past balance and leaves no trace -- right for a number that
 * was simply typed wrong to begin with.
 */
export interface BalanceChange {
  /** What the balance should read after the save. */
  target: string;
  mode: "adjustment" | "opening";
  occurredOn?: string;
  note?: string | null;
}

export interface AccountInput {
  name: string;
  kind: Account["kind"];
  openingBalance?: string;
  currency?: string;
  description?: string | null;
  creditLimit?: string | null;
  billDay?: number | null;
  dueDay?: number | null;
  balance?: BalanceChange;
  /** See TransactionInput.version. */
  version?: number;
}

export interface TransactionInput {
  /**
   * The version of the record this edit was composed against. Sent on an
   * update so a change built on a copy that has since moved on is refused,
   * rather than winning simply by arriving last.
   */
  version?: number;
  /**
   * Made up by the client before the write is sent, so that replaying an
   * entry queued offline adds it once rather than once per attempt. The server
   * treats a repeat as a no-op and hands back the row that landed first.
   */
  clientRef?: string;
  accountId: string;
  toAccountId?: string | null;
  kind: Transaction["kind"];
  amount: string;
  occurredOn: string;
  occurredTime?: string | null;
  categoryId?: string | null;
  payee?: string | null;
  notes?: string | null;
}

/**
 * The entry currently being written, so payee suggestions can be about it
 * rather than about the ledger in general: the shops you use with this account
 * and this category come first, and the overall favourites follow behind rather
 * than the list going empty.
 */
export interface PayeeContext {
  accountId?: string | null;
  categoryId?: string | null;
  kind?: Transaction["kind"] | null;
}

export interface CategoryInput {
  name: string;
  kind: Category["kind"];
  parentId?: string | null;
  icon?: string | null;
  color?: string | null;
}

export interface BudgetInput {
  categoryId: string;
  amount: string;
  period?: Budget["period"];
  periodYear?: number | null;
  periodMonth?: number | null;
}

export interface RecurringInput {
  accountId: string;
  toAccountId?: string | null;
  kind: Transaction["kind"];
  amount: string;
  categoryId?: string | null;
  payee?: string | null;
  notes?: string | null;
  frequency: RecurringTransaction["frequency"];
  intervalN?: number;
  startDate: string;
  endDate?: string | null;
}

/**
 * The single surface every screen talks to. Cloud and local both implement it,
 * so switching modes swaps one object and changes nothing else in the UI.
 */
export interface InvestmentInput {
  name: string;
  kind: InvestmentKind;
  accountId?: string | null;
  currency?: string | null;
  principal?: string;
  monthlyContribution?: string;
  ratePercent?: string;
  compounding?: CompoundingFreq;
  startDate: string;
  maturityDate?: string | null;
  currentValueOverride?: string | null;
  notes?: string | null;
}

export interface Repo {
  readonly mode: "cloud" | "local";

  listAccounts(includeArchived?: boolean): Promise<Account[]>;
  createAccount(input: AccountInput): Promise<Account>;
  updateAccount(id: string, input: Partial<AccountInput>): Promise<Account>;
  archiveAccount(id: string): Promise<void>;
  restoreAccount(id: string): Promise<Account>;
  destroyAccount(id: string): Promise<void>;

  listAccountGroups(): Promise<AccountGroup[]>;
  createAccountGroup(input: { name: string; accountIds: string[]; color?: string | null }): Promise<void>;
  updateAccountGroup(id: string, input: { name: string; accountIds: string[]; color?: string | null }): Promise<void>;
  deleteAccountGroup(id: string): Promise<void>;

  listCategories(includeArchived?: boolean): Promise<Category[]>;
  createCategory(input: CategoryInput): Promise<Category>;
  updateCategory(id: string, input: Partial<CategoryInput>): Promise<Category>;
  archiveCategory(id: string): Promise<void>;
  restoreCategory(id: string): Promise<Category>;

  listTransactions(filter: TransactionFilter): Promise<Paginated<Transaction>>;
  getTransaction(id: string): Promise<Transaction>;
  createTransaction(input: TransactionInput): Promise<Transaction>;
  updateTransaction(id: string, input: TransactionInput): Promise<Transaction>;
  deleteTransaction(id: string): Promise<void>;

  /**
   * Payees typed before, the ones that fit the entry being written first, with
   * what they were filed under.
   */
  payeeSuggestions(query: string, context?: PayeeContext): Promise<PayeeSuggestion[]>;

  listRecurring(): Promise<RecurringTransaction[]>;
  createRecurring(input: RecurringInput): Promise<void>;
  updateRecurring(id: string, input: Partial<RecurringInput>): Promise<void>;
  archiveRecurring(id: string): Promise<void>;
  runRecurring(): Promise<{ created: number }>;

  listBudgets(year?: number, month?: number): Promise<Budget[]>;
  createBudget(input: BudgetInput): Promise<void>;
  updateBudget(id: string, amount: string): Promise<void>;
  archiveBudget(id: string): Promise<void>;

  dashboard(range: {
    startDate?: string;
    endDate?: string;
    period?: string;
    scope?: ViewScope;
  }): Promise<Dashboard>;
  expenseByCategory(range: { startDate?: string; endDate?: string }): Promise<CategorySlice[]>;
  /**
   * The mirror of `expenseByCategory`: where the money came from rather than
   * where it went, over the same range and rolled up the same way.
   */
  incomeByCategory(range: {
    startDate?: string;
    endDate?: string;
    period?: string;
    scope?: ViewScope;
  }): Promise<CategorySlice[]>;
  incomeVsExpense(months: number): Promise<TrendPoint[]>;
  balanceHistory(days: number, accountId?: string): Promise<{ day: string; balance: string }[]>;

  listInvestments(): Promise<InvestmentList>;
  createInvestment(input: InvestmentInput): Promise<Investment>;
  updateInvestment(id: string, input: InvestmentInput): Promise<Investment>;
  archiveInvestment(id: string): Promise<void>;

  household(): Promise<HouseholdStatus>;
  createHousehold(name: string): Promise<HouseholdStatus>;
  inviteToHousehold(role: HouseholdRole): Promise<HouseholdInvite>;
  joinHousehold(code: string): Promise<HouseholdStatus>;
  leaveHousehold(): Promise<void>;
  setMemberRole(userId: string, role: HouseholdRole): Promise<void>;
  removeMember(userId: string): Promise<void>;

  fxRates(): Promise<FxRates>;
  refreshFxRates(): Promise<{ updated: number }>;
  loanSchedule(principal: string, ratePercent: string, months: number): Promise<LoanSchedule>;

  updateSettings(input: Partial<UserSettings> & { name?: string }): Promise<UserSettings>;
  exportCsv(): Promise<Blob>;

  previewImport(file: File): Promise<ImportPreview>;
  commitImport(batchId: string): Promise<{ created: number; skipped: number }>;
  discardImport(batchId: string): Promise<void>;
}
