"use client";

import { useEffect, useState } from "react";
import { onlineManager, useMutationState } from "@tanstack/react-query";

import { opKey } from "@/lib/mutations";
import type { TransactionInput } from "@/lib/repo";
import type { Account, Category, Transaction } from "@/lib/types";

/** Whether the browser currently believes it has a connection. */
export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(onlineManager.isOnline());
    return onlineManager.subscribe(setOnline);
  }, []);
  return online;
}

/**
 * Writes that have been made but have not reached the server yet.
 *
 * A paused mutation is still "pending" as far as the client is concerned, so
 * this is simply everything in flight — which is the honest thing to show:
 * from the user's side there is no difference between a write that is slow and
 * one that is waiting for a signal.
 */
export function usePendingWrites() {
  return useMutationState({
    filters: { status: "pending" },
    select: (m) => m.state.submittedAt,
  }).length;
}

/**
 * Entries added while offline, so the ledger can show them before they sync.
 *
 * Read straight from the mutation queue rather than written into the query
 * cache: nothing has to be rolled back if a write fails, and each row
 * disappears by itself the moment the real one arrives from the server.
 */
export function usePendingTransactions(): TransactionInput[] {
  return useMutationState({
    filters: { mutationKey: opKey("transaction.create"), status: "pending" },
    select: (m) => m.state.variables as TransactionInput,
  }).filter(Boolean);
}

/**
 * Dresses a queued write up as a ledger entry so it can be shown in the list.
 *
 * The names come from whatever is already cached, because the write itself
 * only carries ids. Anything that cannot be resolved is left blank rather than
 * guessed -- a wrong account name on a pending row would be worse than none.
 */
export function pendingAsTransaction(
  input: TransactionInput,
  accounts: Account[],
  categories: Category[],
): Transaction {
  const account = accounts.find((a) => a.id === input.accountId);
  const to = input.toAccountId ? accounts.find((a) => a.id === input.toAccountId) : null;
  const category = input.categoryId ? categories.find((c) => c.id === input.categoryId) : null;
  const parent = category?.parentId
    ? (categories.find((c) => c.id === category.parentId) ?? null)
    : null;

  return {
    // Prefixed so it cannot collide with a real row, and stable across renders
    // for the same queued write.
    id: `pending:${input.clientRef ?? `${input.accountId}:${input.amount}:${input.occurredOn}`}`,
    ownerId: "",
    ownerName: "",
    accountId: input.accountId,
    accountName: account?.name ?? "",
    toAccountId: input.toAccountId ?? null,
    toAccountName: to?.name ?? null,
    kind: input.kind,
    amount: input.amount,
    currency: account?.currency ?? "INR",
    occurredOn: input.occurredOn,
    occurredTime: input.occurredTime ?? null,
    categoryId: input.categoryId ?? null,
    categoryName: category?.name ?? null,
    categoryIcon: category?.icon ?? null,
    categoryColor: category?.color ?? parent?.color ?? null,
    parentCategoryName: parent?.name ?? null,
    payee: input.payee ?? null,
    notes: input.notes ?? null,
    receiptUrl: null,
    recurringId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    // Nothing has been assigned one yet; it gets a real version when it lands.
    version: 0,
    pending: true,
  };
}
