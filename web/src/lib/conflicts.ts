"use client";

import { useSyncExternalStore } from "react";

import type { OpName } from "./mutations";

export interface Conflict {
  id: string;
  op: OpName;
  /** What the user tried to write. */
  variables: unknown;
  /** The record as the server holds it now. */
  current: Record<string, unknown>;
  message: string;
}

/**
 * Conflicts waiting for the user to decide.
 *
 * A conflict on a write made minutes ago while offline cannot be answered by a
 * toast: the screen that produced it is long gone, and the change would be
 * lost the moment the message faded. They collect here instead, and the app
 * asks about them at the next opportunity.
 *
 * Deliberately outside React state -- they arrive from the mutation cache,
 * which has no component to belong to.
 */
let conflicts: Conflict[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function addConflict(conflict: Conflict) {
  // One entry can only be in conflict with itself once; a repeat is the same
  // argument, not a new one.
  conflicts = [...conflicts.filter((c) => c.id !== conflict.id), conflict];
  emit();
}

export function dropConflict(id: string) {
  conflicts = conflicts.filter((c) => c.id !== id);
  emit();
}

export function useConflicts(): Conflict[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => conflicts,
    () => [],
  );
}

/** The id of the record an operation was aimed at, for de-duplication. */
export function targetOf(op: OpName, variables: unknown): string {
  const v = variables as { id?: string } | undefined;
  return `${op}:${v?.id ?? "unknown"}`;
}
