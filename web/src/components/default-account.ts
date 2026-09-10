"use client";

import { useCallback } from "react";

import { useApp } from "@/lib/app-context";
import type { UserSettings } from "@/lib/types";

/**
 * Sets (or clears) the account a new entry starts on.
 *
 * `defaultAccountIdSet` is the flag that tells the server this field is being
 * changed on purpose: null on its own is indistinguishable from "not sent", so
 * without it clearing the default would be silently ignored. The local repo
 * drops the flag and just stores what it is given.
 */
export function useSetDefaultAccount() {
  const { repo, applySettings } = useApp();

  return useCallback(
    async (accountId: string | null) => {
      await repo.updateSettings({
        defaultAccountId: accountId,
        defaultAccountIdSet: true,
      } as Partial<UserSettings>);
      applySettings({ defaultAccountId: accountId });
    },
    [repo, applySettings],
  );
}
