"use client";

import { api, qs } from "./api";
import type {
  Repo, TransactionFilter, AccountInput, TransactionInput, CategoryInput,
  BudgetInput, RecurringInput, InvestmentInput, PayeeContext,
} from "./repo";
import type {
  Account, AccountGroup, Budget, Category, CategorySlice, Dashboard, FxRates,
  Household, HouseholdInvite, HouseholdRole, HouseholdStatus, ImportPreview,
  Investment, InvestmentList, LoanSchedule, Paginated, RecurringTransaction,
  PayeeSuggestion, Transaction, TrendPoint, UserSettings,
} from "./types";

/** Thin pass-through: the server already does the work. */
export const cloudRepo: Repo = {
  mode: "cloud",

  listAccounts: (includeArchived = false) =>
    api<Account[]>(`/accounts${qs({ includeArchived: includeArchived || undefined })}`),
  createAccount: (body: AccountInput) => api<Account>("/accounts", { method: "POST", body }),
  updateAccount: (id, body) => api<Account>(`/accounts/${id}`, { method: "PATCH", body }),
  archiveAccount: (id) => api<void>(`/accounts/${id}`, { method: "DELETE" }),
  restoreAccount: (id) => api<Account>(`/accounts/${id}/restore`, { method: "POST" }),
  destroyAccount: (id) => api<void>(`/accounts/${id}/destroy`, { method: "DELETE" }),

  listAccountGroups: () => api<AccountGroup[]>("/account-groups"),
  createAccountGroup: (body) => api<void>("/account-groups", { method: "POST", body }),
  updateAccountGroup: (id, body) => api<void>(`/account-groups/${id}`, { method: "PUT", body }),
  deleteAccountGroup: (id) => api<void>(`/account-groups/${id}`, { method: "DELETE" }),

  listCategories: (includeArchived = false) =>
    api<Category[]>(`/categories${qs({ includeArchived: includeArchived || undefined })}`),
  createCategory: (body: CategoryInput) => api<Category>("/categories", { method: "POST", body }),
  updateCategory: (id, body) => api<Category>(`/categories/${id}`, { method: "PATCH", body }),
  archiveCategory: (id) => api<void>(`/categories/${id}`, { method: "DELETE" }),
  restoreCategory: (id) => api<Category>(`/categories/${id}/restore`, { method: "POST" }),

  listTransactions: (filter: TransactionFilter) =>
    api<Paginated<Transaction>>(`/transactions${qs(filter as Record<string, unknown>)}`),
  getTransaction: (id) => api<Transaction>(`/transactions/${id}`),
  createTransaction: (body: TransactionInput) =>
    api<Transaction>("/transactions", { method: "POST", body }),
  updateTransaction: (id, body) =>
    api<Transaction>(`/transactions/${id}`, { method: "PUT", body }),
  deleteTransaction: (id) => api<void>(`/transactions/${id}`, { method: "DELETE" }),

  payeeSuggestions: (query: string, context: PayeeContext = {}) =>
    api<PayeeSuggestion[]>(
      `/transactions/payees${qs({
        q: query || undefined,
        limit: 8,
        accountId: context.accountId || undefined,
        categoryId: context.categoryId || undefined,
        kind: context.kind || undefined,
      })}`,
    ),

  listRecurring: () => api<RecurringTransaction[]>("/recurring"),
  createRecurring: (body: RecurringInput) => api<void>("/recurring", { method: "POST", body }),
  updateRecurring: (id, body) => api<void>(`/recurring/${id}`, { method: "PATCH", body }),
  archiveRecurring: (id) => api<void>(`/recurring/${id}`, { method: "DELETE" }),
  runRecurring: () => api<{ created: number }>("/recurring/run", { method: "POST" }),

  listBudgets: (year, month) => api<Budget[]>(`/budgets${qs({ year, month })}`),
  createBudget: (body: BudgetInput) => api<void>("/budgets", { method: "POST", body }),
  updateBudget: (id, amount) => api<void>(`/budgets/${id}`, { method: "PATCH", body: { amount } }),
  archiveBudget: (id) => api<void>(`/budgets/${id}`, { method: "DELETE" }),

  dashboard: (range) => api<Dashboard>(`/reports/dashboard${qs(range)}`),
  expenseByCategory: (range) => api<CategorySlice[]>(`/reports/expense-by-category${qs(range)}`),
  incomeByCategory: (range) => api<CategorySlice[]>(`/reports/income-by-category${qs(range)}`),
  incomeVsExpense: (months) => api<TrendPoint[]>(`/reports/income-vs-expense${qs({ months })}`),
  balanceHistory: (days, accountId) =>
    api<{ day: string; balance: string }[]>(`/reports/balance-history${qs({ days, accountId })}`),

  listInvestments: () => api<InvestmentList>("/investments"),
  createInvestment: (body: InvestmentInput) =>
    api<Investment>("/investments", { method: "POST", body }),
  updateInvestment: (id, body) =>
    api<Investment>(`/investments/${id}`, { method: "PUT", body }),
  archiveInvestment: (id) => api<void>(`/investments/${id}`, { method: "DELETE" }),

  household: () => api<HouseholdStatus>("/household"),
  createHousehold: (name) => api<HouseholdStatus>("/household", { method: "POST", body: { name } }),
  inviteToHousehold: (role) =>
    api<HouseholdInvite>("/household/invite", { method: "POST", body: { role } }),
  joinHousehold: (code) =>
    api<HouseholdStatus>("/household/join", { method: "POST", body: { code } }),
  leaveHousehold: () => api<void>("/household/leave", { method: "POST" }),
  setMemberRole: (userId, role) =>
    api<void>(`/household/members/${userId}`, { method: "PATCH", body: { role } }),
  removeMember: (userId) => api<void>(`/household/members/${userId}`, { method: "DELETE" }),

  fxRates: () => api<FxRates>("/fx/rates"),
  refreshFxRates: () => api<{ updated: number }>("/fx/refresh", { method: "POST" }),
  loanSchedule: (principal, ratePercent, months) =>
    api<LoanSchedule>(`/calc/loan${qs({ principal, ratePercent, months })}`),

  updateSettings: (body) => api<UserSettings>("/settings", { method: "PATCH", body }),
  exportCsv: async () => {
    const res = await api<Response>("/settings/export", { raw: true });
    return res.blob();
  },

  previewImport: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api<ImportPreview>("/imports/preview", { method: "POST", body: form });
  },
  commitImport: (batchId) =>
    api<{ created: number; skipped: number }>(`/imports/${batchId}/commit`, { method: "POST" }),
  discardImport: (batchId) => api<void>(`/imports/${batchId}/discard`, { method: "POST" }),
};
