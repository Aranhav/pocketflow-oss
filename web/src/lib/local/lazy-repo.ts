"use client";

import type { Repo } from "../repo";

/**
 * The on-device repository, loaded only if someone actually uses it.
 *
 * Local mode is backed by Dexie, which is roughly 146 KB of the bundle. It was
 * reaching everybody: `app-context` and `mutations` both imported the real
 * repository at module scope, and both are in the shell that every route pulls
 * in — so a cloud-only user downloaded and parsed an IndexedDB ORM they would
 * never call a single method on.
 *
 * This stands in for it. Every member of `Repo` is a method returning a
 * promise, so a stub that resolves the module first and then forwards the call
 * is indistinguishable from the real thing at the call site: the interface is
 * unchanged, nothing awaits differently, and the first local-mode read pays a
 * one-time import that is already in flight from `ensureSeeded` anyway.
 *
 * The module is imported once and the promise cached, so concurrent calls
 * during a mode switch share a single load rather than racing.
 */
let pending: Promise<typeof import("./local-repo")> | null = null;

function load() {
  return (pending ??= import("./local-repo"));
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyFn = (...args: any[]) => Promise<unknown>;

/** Bound methods, memoised so repeated access returns a stable function. */
const bound = new Map<string, AnyFn>();

export const localRepo: Repo = new Proxy({} as Repo, {
  get(_target, property) {
    // The one non-method member. Answering it without a load keeps `repo.mode`
    // synchronous, which is what every caller expects of it.
    if (property === "mode") return "local";
    // Guard against anything that probes the object rather than calling it:
    // returning a function for `then` would make this look like a thenable and
    // hang any `await` that touched it.
    if (typeof property !== "string" || property === "then") return undefined;

    const cached = bound.get(property);
    if (cached) return cached;

    const forward: AnyFn = (...args) =>
      load().then((module) => (module.localRepo as any)[property](...args));
    bound.set(property, forward);
    return forward;
  },
});

/** Prepares the on-device database, pulling Dexie in with it. */
export function ensureSeeded(currency = "INR") {
  return load().then((module) => module.ensureSeeded(currency));
}
