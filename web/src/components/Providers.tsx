"use client";

import { useEffect, useState } from "react";
import CssBaseline from "@mui/material/CssBaseline";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { ThemeProvider } from "@mui/material/styles";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { MutationCache, QueryClient, onlineManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";

import { AppProvider } from "@/lib/app-context";
import { addConflict, targetOf } from "@/lib/conflicts";
import { ApiError } from "@/lib/api";
import { registerMutationDefaults, type OpName } from "@/lib/mutations";
import { createPersister, currentScope } from "@/lib/query-persist";
import { theme } from "@/theme";
import { ToastProvider } from "./Toast";
import { ServiceWorker } from "./ServiceWorker";

/** A week: long enough that a phone left in a drawer still opens on real data,
 *  short enough that genuinely abandoned caches do not linger. */
const CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => {
    const qc = new QueryClient({
      // A write refused because the record moved on is caught here rather than
      // at the call site: by the time a queued offline write is replayed, the
      // component that made it is usually gone.
      mutationCache: new MutationCache({
        onError: (error, variables, _context, mutation) => {
          if (!(error instanceof ApiError) || error.status !== 409) return;
          if (!error.current || typeof error.current !== "object") return;
          const op = mutation.options.mutationKey?.[1] as OpName | undefined;
          if (!op) return;
          addConflict({
            id: targetOf(op, variables),
            op,
            variables,
            current: error.current as Record<string, unknown>,
            message: error.message,
          });
        },
      }),
      defaultOptions: {
        queries: {
          // The ledger changes only when this user changes it, so cached data
          // stays trustworthy long enough to make navigation feel instant.
          staleTime: 30_000,
          // Must outlive the persisted copy, or restored entries would be
          // collected on arrival and the app would start cold anyway.
          gcTime: CACHE_MAX_AGE,
          refetchOnWindowFocus: false,
          // Coming back from a dead zone should refill the screen by itself.
          refetchOnReconnect: true,
          retry: (count, error) => {
            const status = (error as { status?: number })?.status;
            if (status && status >= 400 && status < 500) return false;
            return count < 2;
          },
        },
      },
    });
    registerMutationDefaults(qc);
    return qc;
  });

  // Scoped per user *and* per data mode, so two people on one device never see
  // each other's cache and cloud figures never surface in on-device mode.
  // The scope is passed as a getter rather than a string: this persister is
  // built once, and the mode can be switched at runtime.
  const [persister] = useState(() => createPersister(currentScope));

  useEffect(() => {
    // Writes made offline sit paused in the queue. Nothing replays them on its
    // own after a reload, so a reconnection is the cue to flush the backlog.
    const flush = () => {
      if (onlineManager.isOnline()) void client.resumePausedMutations();
    };
    flush();
    return onlineManager.subscribe(flush);
  }, [client]);

  return (
    <>
      <InitColorSchemeScript attribute="class" defaultMode="system" />
      <PersistQueryClientProvider
        client={client}
        persistOptions={{
          persister,
          maxAge: CACHE_MAX_AGE,
          // Bump when a cached shape changes, so an old cache is discarded
          // rather than fed to code that no longer understands it.
          buster: "v2",
        }}
        onSuccess={() => {
          // Restored first, replayed second: the queue is only complete once
          // the persisted client has finished loading.
          void client.resumePausedMutations();
          // A restored entry arrives with its original `dataUpdatedAt`, and
          // react-query honours `staleTime` from that moment -- so anything
          // that changed the data from outside the mutation layer (an import, a
          // mode switch, a migration, the local DB edited underneath us) stayed
          // invisible for a full 30 seconds. The dashboard sat on a stale zero
          // with real rows in the database. Invalidating everything here marks
          // the restored cache as needing a refresh without discarding it: the
          // last known figures stay on screen and are corrected as the
          // background refetches land.
          void client.invalidateQueries();
        }}
      >
        <ThemeProvider theme={theme} defaultMode="system">
          <CssBaseline enableColorScheme />
          <LocalizationProvider dateAdapter={AdapterDateFns}>
            <ToastProvider>
              <AppProvider>{children}</AppProvider>
              <ServiceWorker />
            </ToastProvider>
          </LocalizationProvider>
        </ThemeProvider>
      </PersistQueryClientProvider>
    </>
  );
}
