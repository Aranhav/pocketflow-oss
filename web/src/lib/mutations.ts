"use client";

import type { QueryClient } from "@tanstack/react-query";

import { cloudRepo } from "./cloud-repo";
import { localRepo } from "./local/lazy-repo";
import { modeStore } from "./session";
import type { Repo } from "./repo";

/**
 * Every write the app can make, addressable by name.
 *
 * A write started while offline is paused and stored, and may only be replayed
 * after the app has been closed and reopened — by which time the closure that
 * originally issued it is long gone. Naming the operations lets a restored
 * mutation find its way back to the right repository method.
 *
 * The repository is resolved per call rather than captured, so a write queued
 * in cloud mode still goes to the server even if the component that made it
 * has since been unmounted.
 */
function activeRepo(): Repo {
  return modeStore.get() === "local" ? localRepo : cloudRepo;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Op = (repo: Repo, vars: any) => Promise<unknown>;

export const OPS = {
  "transaction.create": (r, v) => r.createTransaction(v),
  "transaction.update": (r, v) => r.updateTransaction(v.id, v.input),
  "transaction.delete": (r, v) => r.deleteTransaction(v),

  "account.create": (r, v) => r.createAccount(v),
  "account.update": (r, v) => r.updateAccount(v.id, v.input),
  "account.archive": (r, v) => r.archiveAccount(v),
  "account.restore": (r, v) => r.restoreAccount(v),
  "account.destroy": (r, v) => r.destroyAccount(v),

  "group.create": (r, v) => r.createAccountGroup(v),
  "group.delete": (r, v) => r.deleteAccountGroup(v),

  "category.create": (r, v) => r.createCategory(v),
  "category.update": (r, v) => r.updateCategory(v.id, v.input),
  "category.archive": (r, v) => r.archiveCategory(v),
  "category.restore": (r, v) => r.restoreCategory(v),

  "budget.create": (r, v) => r.createBudget(v),
  "budget.update": (r, v) => r.updateBudget(v.id, v.amount),
  "budget.archive": (r, v) => r.archiveBudget(v),

  "recurring.create": (r, v) => r.createRecurring(v),
  "recurring.update": (r, v) => r.updateRecurring(v.id, v.input),
  "recurring.archive": (r, v) => r.archiveRecurring(v),
  "recurring.run": (r) => r.runRecurring(),

  "investment.create": (r, v) => r.createInvestment(v),
  "investment.update": (r, v) => r.updateInvestment(v.id, v.input),
  "investment.archive": (r, v) => r.archiveInvestment(v),

  "fx.refresh": (r) => r.refreshFxRates(),

  "household.create": (r, v) => r.createHousehold(v),
  "household.invite": (r, v) => r.inviteToHousehold(v),
  "household.join": (r, v) => r.joinHousehold(v),
  "household.leave": (r) => r.leaveHousehold(),
  "household.setRole": (r, v) => r.setMemberRole(v.userId, v.role),
  "household.removeMember": (r, v) => r.removeMember(v),
} satisfies Record<string, Op>;

export type OpName = keyof typeof OPS;

/**
 * Retry a write only when retrying could plausibly help.
 *
 * A dropped connection throws with no status, so it retries -- and while
 * offline the retry is held rather than burned, which is what queues the entry.
 * Anything the server actually answered in the 4xx range is a considered "no":
 * a stale version or a rejected field will be just as stale next time, and
 * hammering it only delays telling the user.
 */
export function retryWrite(count: number, error: unknown): boolean {
  const status = (error as { status?: number })?.status;
  if (status && status >= 400 && status < 500) return false;
  return count < 3;
}

/** Runs one operation directly, for resolving a conflict outside a component. */
export function runOp(name: OpName, vars: unknown): Promise<unknown> {
  return (OPS[name] as Op)(activeRepo(), vars);
}

export const opKey = (name: OpName) => ["op", name] as const;

/**
 * Teaches the client how to run each write on its own.
 *
 * Needed for two things: resuming a write that was queued before the app was
 * last closed, and retrying one whose connection dropped mid-flight.
 */
export function registerMutationDefaults(client: QueryClient) {
  for (const name of Object.keys(OPS) as OpName[]) {
    client.setMutationDefaults(opKey(name), {
      mutationFn: (vars: unknown) => (OPS[name] as Op)(activeRepo(), vars),
      // "offlineFirst" attempts the write immediately either way. If it fails
      // with no connection the retry is held rather than burned, so the entry
      // waits in the queue instead of surfacing an error the user cannot act on.
      networkMode: "offlineFirst",
      retry: retryWrite,
      retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000),
    });
  }
}
