"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
} from "@tanstack/react-query";

import { useApp } from "@/lib/app-context";
import { opKey, retryWrite, type OpName } from "@/lib/mutations";
import type { HouseholdRole, ViewScope } from "@/lib/types";
import type {
  AccountInput, BudgetInput, CategoryInput, InvestmentInput, PayeeContext,
  RecurringInput, TransactionFilter, TransactionInput,
} from "@/lib/repo";

/** Cache keys are namespaced by mode so switching never shows the other store's data. */
export const keys = {
  accounts: (mode: string, archived: boolean) => [mode, "accounts", archived] as const,
  groups: (mode: string) => [mode, "account-groups"] as const,
  categories: (mode: string, archived: boolean) => [mode, "categories", archived] as const,
  transactions: (mode: string, filter: TransactionFilter) => [mode, "transactions", filter] as const,
  budgets: (mode: string, y?: number, m?: number) => [mode, "budgets", y, m] as const,
  recurring: (mode: string) => [mode, "recurring"] as const,
  dashboard: (mode: string, range: unknown) => [mode, "dashboard", range] as const,
  incomeCategories: (mode: string, range: unknown) => [mode, "income-categories", range] as const,
  trend: (mode: string, months: number) => [mode, "trend", months] as const,
  balances: (mode: string, days: number, accountId?: string) =>
    [mode, "balance-history", days, accountId] as const,
  investments: (mode: string) => [mode, "investments"] as const,
  fxRates: (mode: string) => [mode, "fx-rates"] as const,
  household: (mode: string) => [mode, "household"] as const,
  payees: (mode: string, q: string, context: unknown) =>
    [mode, "payees", q, context] as const,
};

export function useAccounts(includeArchived = false) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.accounts(mode, includeArchived),
    queryFn: () => repo.listAccounts(includeArchived),
  });
}

export function useAccountGroups() {
  const { repo, mode } = useApp();
  return useQuery({ queryKey: keys.groups(mode), queryFn: () => repo.listAccountGroups() });
}

export function useCategories(includeArchived = false) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.categories(mode, includeArchived),
    queryFn: () => repo.listCategories(includeArchived),
    // Categories change rarely; keeping them warm makes every form open instantly.
    staleTime: 5 * 60_000,
  });
}

export function useTransactions(filter: TransactionFilter) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.transactions(mode, filter),
    queryFn: () => repo.listTransactions(filter),
    placeholderData: (previous) => previous,
  });
}

export function useBudgets(year?: number, month?: number) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.budgets(mode, year, month),
    queryFn: () => repo.listBudgets(year, month),
  });
}

export function useRecurring() {
  const { repo, mode } = useApp();
  return useQuery({ queryKey: keys.recurring(mode), queryFn: () => repo.listRecurring() });
}

export function useDashboard(range: {
  period?: string;
  startDate?: string;
  endDate?: string;
  scope?: ViewScope;
}) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.dashboard(mode, range),
    queryFn: () => repo.dashboard(range),
  });
}

/** Where the money came from, over the same window as the spend breakdown. */
export function useIncomeByCategory(range: {
  startDate?: string;
  endDate?: string;
  period?: string;
  scope?: ViewScope;
}) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.incomeCategories(mode, range),
    queryFn: () => repo.incomeByCategory(range),
  });
}

export function useTrend(months = 6) {
  const { repo, mode } = useApp();
  return useQuery({ queryKey: keys.trend(mode, months), queryFn: () => repo.incomeVsExpense(months) });
}

export function useBalanceHistory(days = 30, accountId?: string) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.balances(mode, days, accountId),
    queryFn: () => repo.balanceHistory(days, accountId),
  });
}

/**
 * Anything that changes money invalidates everything derived from it. Being
 * broad here is deliberate: a stale balance is a correctness bug, and these
 * queries are cheap.
 */
function useLedgerMutation<TArgs, TResult>(
  name: OpName,
  fn: (args: TArgs) => Promise<TResult>,
  options?: Omit<UseMutationOptions<TResult, Error, TArgs>, "mutationFn">,
) {
  const queryClient = useQueryClient();
  const { mode } = useApp();
  return useMutation({
    // The key is what lets a write queued offline be found and replayed after
    // the app has been closed and reopened; the inline function is what runs
    // while this component is still mounted. Both reach the same repository.
    mutationKey: opKey(name),
    mutationFn: fn,
    networkMode: "offlineFirst",
    retry: retryWrite,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 30_000),
    ...options,
    onSuccess: (data, vars, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: [mode] });
      options?.onSuccess?.(data, vars, onMutateResult, context);
    },
  });
}

export function useCreateTransaction() {
  const { repo } = useApp();
  return useLedgerMutation("transaction.create", (input: TransactionInput) => repo.createTransaction(input));
}

export function useUpdateTransaction() {
  const { repo } = useApp();
  return useLedgerMutation("transaction.update", ({ id, input }: { id: string; input: TransactionInput }) =>
    repo.updateTransaction(id, input),
  );
}

export function useDeleteTransaction() {
  const { repo } = useApp();
  return useLedgerMutation("transaction.delete", (id: string) => repo.deleteTransaction(id));
}

export function useCreateAccount() {
  const { repo } = useApp();
  return useLedgerMutation("account.create", (input: AccountInput) => repo.createAccount(input));
}

export function useUpdateAccount() {
  const { repo } = useApp();
  return useLedgerMutation("account.update", ({ id, input }: { id: string; input: Partial<AccountInput> }) =>
    repo.updateAccount(id, input),
  );
}

export function useArchiveAccount() {
  const { repo } = useApp();
  return useLedgerMutation("account.archive", (id: string) => repo.archiveAccount(id));
}

export function useRestoreAccount() {
  const { repo } = useApp();
  return useLedgerMutation("account.restore", (id: string) => repo.restoreAccount(id));
}

export function useDestroyAccount() {
  const { repo } = useApp();
  return useLedgerMutation("account.destroy", (id: string) => repo.destroyAccount(id));
}

export function useCreateCategory() {
  const { repo } = useApp();
  return useLedgerMutation("category.create", (input: CategoryInput) => repo.createCategory(input));
}

export function useUpdateCategory() {
  const { repo } = useApp();
  return useLedgerMutation("category.update", ({ id, input }: { id: string; input: Partial<CategoryInput> }) =>
    repo.updateCategory(id, input),
  );
}

export function useArchiveCategory() {
  const { repo } = useApp();
  return useLedgerMutation("category.archive", (id: string) => repo.archiveCategory(id));
}

export function useRestoreCategory() {
  const { repo } = useApp();
  return useLedgerMutation("category.restore", (id: string) => repo.restoreCategory(id));
}

export function useCreateBudget() {
  const { repo } = useApp();
  return useLedgerMutation("budget.create", (input: BudgetInput) => repo.createBudget(input));
}

export function useUpdateBudget() {
  const { repo } = useApp();
  return useLedgerMutation("budget.update", ({ id, amount }: { id: string; amount: string }) =>
    repo.updateBudget(id, amount),
  );
}

export function useArchiveBudget() {
  const { repo } = useApp();
  return useLedgerMutation("budget.archive", (id: string) => repo.archiveBudget(id));
}

export function useCreateRecurring() {
  const { repo } = useApp();
  return useLedgerMutation("recurring.create", (input: RecurringInput) => repo.createRecurring(input));
}

export function useUpdateRecurring() {
  const { repo } = useApp();
  return useLedgerMutation("recurring.update", ({ id, input }: { id: string; input: Partial<RecurringInput> }) =>
    repo.updateRecurring(id, input),
  );
}

export function useArchiveRecurring() {
  const { repo } = useApp();
  return useLedgerMutation("recurring.archive", (id: string) => repo.archiveRecurring(id));
}

export function useRunRecurring() {
  const { repo } = useApp();
  return useLedgerMutation("recurring.run", () => repo.runRecurring());
}

export function useCreateAccountGroup() {
  const { repo } = useApp();
  return useLedgerMutation("group.create", (input: { name: string; accountIds: string[]; color?: string | null }) =>
    repo.createAccountGroup(input),
  );
}

export function useDeleteAccountGroup() {
  const { repo } = useApp();
  return useLedgerMutation("group.delete", (id: string) => repo.deleteAccountGroup(id));
}

export function useInvestments() {
  const { repo, mode } = useApp();
  return useQuery({ queryKey: keys.investments(mode), queryFn: () => repo.listInvestments() });
}

export function useFxRates() {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.fxRates(mode),
    queryFn: () => repo.fxRates(),
    // Rates publish daily; refetching more often just adds latency.
    staleTime: 60 * 60_000,
  });
}

export function useCreateInvestment() {
  const { repo } = useApp();
  return useLedgerMutation("investment.create", (input: InvestmentInput) => repo.createInvestment(input));
}

export function useUpdateInvestment() {
  const { repo } = useApp();
  return useLedgerMutation("investment.update", ({ id, input }: { id: string; input: InvestmentInput }) =>
    repo.updateInvestment(id, input),
  );
}

export function useArchiveInvestment() {
  const { repo } = useApp();
  return useLedgerMutation("investment.archive", (id: string) => repo.archiveInvestment(id));
}

export function useRefreshFxRates() {
  const { repo } = useApp();
  return useLedgerMutation("fx.refresh", () => repo.refreshFxRates());
}

export function useHousehold() {
  const { repo, mode } = useApp();
  return useQuery({ queryKey: keys.household(mode), queryFn: () => repo.household() });
}

export function useCreateHousehold() {
  const { repo } = useApp();
  return useLedgerMutation("household.create", (name: string) => repo.createHousehold(name));
}

export function useInviteToHousehold() {
  const { repo } = useApp();
  return useLedgerMutation("household.invite", (role: HouseholdRole) => repo.inviteToHousehold(role));
}

export function useJoinHousehold() {
  const { repo } = useApp();
  return useLedgerMutation("household.join", (code: string) => repo.joinHousehold(code));
}

export function useLeaveHousehold() {
  const { repo } = useApp();
  return useLedgerMutation("household.leave", () => repo.leaveHousehold());
}

export function useSetMemberRole() {
  const { repo } = useApp();
  return useLedgerMutation("household.setRole", ({ userId, role }: { userId: string; role: HouseholdRole }) =>
    repo.setMemberRole(userId, role),
  );
}

export function useRemoveMember() {
  const { repo } = useApp();
  return useLedgerMutation("household.removeMember", (userId: string) => repo.removeMember(userId));
}

/**
 * Payees, ranked for the entry on screen.
 *
 * The account, category and kind travel with the query, so the suggestions
 * follow whatever the form is currently set to rather than being one fixed list
 * of favourites.
 */
export function usePayeeSuggestions(
  query: string,
  enabled = true,
  context: PayeeContext = {},
) {
  const { repo, mode } = useApp();
  return useQuery({
    queryKey: keys.payees(mode, query, context),
    queryFn: () => repo.payeeSuggestions(query, context),
    enabled,
    // Suggestions only change when new spending is recorded.
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
}
