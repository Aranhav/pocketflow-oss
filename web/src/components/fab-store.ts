"use client";

import { useSyncExternalStore } from "react";

/**
 * What the floating + does on the page you are looking at.
 *
 * The FAB lives in the shell, but the thing it should do belongs to the page:
 * on Accounts it adds an account, on Recurring it starts a schedule. Passing
 * that down would mean threading a callback through the router, so instead the
 * page pushes its action into this one-slot store on mount and the shell reads
 * it. Where no page has registered anything the shell falls back to adding a
 * transaction, which is the right answer nearly everywhere else.
 *
 * One slot, not a stack: exactly one page is on screen at a time. React flushes
 * every effect cleanup in a commit before any effect body, so the outgoing
 * page always clears before the incoming one registers — the identity check in
 * the unsubscriber is belt and braces for the case where it does not.
 */
export interface PrimaryAction {
  /** Phrased as the action itself, for the button's aria-label: "Add account". */
  label: string;
  run: () => void;
}

let current: PrimaryAction | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return current;
}

// Nothing is registered during the server render, so the shell's first paint
// matches on both sides and hydration stays quiet.
function getServerSnapshot(): PrimaryAction | null {
  return null;
}

/**
 * Claim the FAB for this page. Call from an effect and return the result as the
 * cleanup, so leaving the page hands the FAB back.
 */
export function registerPrimaryAction(action: PrimaryAction): () => void {
  current = action;
  emit();
  return () => {
    if (current !== action) return;
    current = null;
    emit();
  };
}

/** The action the current page registered, or null for the shell's default. */
export function usePrimaryAction(): PrimaryAction | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
