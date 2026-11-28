/**
 * Tags the owner's own browser as internal traffic. Visit any page once with
 * ?kaiross_internal=1 to set it, ?kaiross_internal=0 to clear it. The flag
 * lives in localStorage and is sent to PostHog and GA4 as `internal: true`.
 */
export const INTERNAL_PARAM = 'kaiross_internal';
export const INTERNAL_STORAGE_KEY = 'kaiross_internal';

type FlagWindow = Pick<Window, 'location' | 'localStorage'>;

const currentWindow = (): FlagWindow | undefined =>
  typeof window === 'undefined' ? undefined : window;

/** Reads the query string: 'set' for =1, 'clear' for =0, null otherwise. */
export function parseInternalParam(search: string): 'set' | 'clear' | null {
  const value = new URLSearchParams(search).get(INTERNAL_PARAM);
  if (value === '1') return 'set';
  if (value === '0') return 'clear';
  return null;
}

export function isInternal(win: FlagWindow | undefined = currentWindow()): boolean {
  if (!win) return false;
  try {
    return win.localStorage.getItem(INTERNAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Applies the URL param to localStorage, then reports whether the flag is set. */
export function syncInternalFlag(win: FlagWindow | undefined = currentWindow()): boolean {
  if (!win) return false;
  try {
    const action = parseInternalParam(win.location.search);
    if (action === 'set') win.localStorage.setItem(INTERNAL_STORAGE_KEY, '1');
    if (action === 'clear') win.localStorage.removeItem(INTERNAL_STORAGE_KEY);
  } catch {
    // Storage can be blocked (private mode, disabled cookies); treat as not internal.
  }
  return isInternal(win);
}
