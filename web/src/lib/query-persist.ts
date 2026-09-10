"use client";

import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";

import { modeStore, sessionStore } from "./session";
import type { DataMode } from "./types";

/**
 * Keeps the query cache in IndexedDB so the app opens on real data.
 *
 * Without this, a cold start shows spinners while the network answers, and a
 * cold start with no network shows nothing at all. With it, the last known
 * ledger paints immediately and is then refreshed in the background — which is
 * both what "fast" means in practice and what makes the app usable on a train.
 *
 * IndexedDB rather than localStorage: a few thousand transactions comfortably
 * exceed the 5 MB localStorage ceiling, and writing that much JSON
 * synchronously on every cache change would stutter the UI.
 */
const DB_NAME = "pocketflow-cache";
const STORE = "queries";
const KEY = "client";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest,
): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const request = fn(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Which cache this device is currently reading and writing.
 *
 * The user id is in the key because two people sharing a device must never see
 * each other's cached ledger. The data mode is in it for the same reason one
 * step further in: local mode and cloud mode are two entirely different sets of
 * books, and a single key let one paint the other's figures for a frame — real
 * cloud balances flashing up in on-device mode, and the reverse.
 */
export function scopeFor(mode: DataMode, userId: string | undefined): string {
  return `${mode}:${userId ?? "anon"}`;
}

/** The scope implied by what is in localStorage right now. */
export function currentScope(): string {
  if (typeof window === "undefined") return scopeFor("cloud", undefined);
  return scopeFor(modeStore.get(), sessionStore.get()?.user?.id);
}

const keyFor = (scope: string) => `${KEY}:${scope}`;

/**
 * A persister that resolves its scope on every read and write.
 *
 * The scope is a function rather than a string because the mode can change
 * while the app is running, and the provider builds the persister exactly once
 * (`useState`). Recreating it would mean remounting `PersistQueryClientProvider`
 * and replaying a restore mid-session; reading the scope late is the smaller,
 * safer half of that trade — every put and get simply lands in the right box.
 */
export function createPersister(scope: () => string): Persister {
  return {
    persistClient: async (client: PersistedClient) => {
      try {
        await run("readwrite", (store) => store.put(client, keyFor(scope())));
      } catch {
        // A private window or a storage-quota refusal is not worth an error:
        // the app still works, it just starts cold next time.
      }
    },
    restoreClient: async () => {
      try {
        return await run<PersistedClient>("readonly", (store) => store.get(keyFor(scope())));
      } catch {
        return undefined;
      }
    },
    removeClient: async () => {
      try {
        await run("readwrite", (store) => store.delete(keyFor(scope())));
      } catch {
        /* nothing to clean up */
      }
    },
  };
}

/** Drops one scope's cached ledger, leaving every other scope intact. */
export async function removePersistedScope(scope: string) {
  try {
    await run("readwrite", (store) => store.delete(keyFor(scope)));
  } catch {
    /* already gone */
  }
}

/** Drops every cached ledger on this device. Used when signing out. */
export async function clearPersistedCache() {
  try {
    await run("readwrite", (store) => store.clear());
  } catch {
    /* already gone */
  }
}
