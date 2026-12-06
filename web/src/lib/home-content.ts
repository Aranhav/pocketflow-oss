/**
 * The words on the public homepage and in its metadata, as plain data so the
 * page, the share image and the tests read the same strings. Every claim here
 * is something the app does today (see the README); add nothing that is not.
 */

/** Used as-is (absolute) and kept to 60 characters so a result page does not truncate it. */
export const HOME_TITLE = "PocketFlow – free personal finance tracker";

/** At most 155 characters. */
export const HOME_DESCRIPTION =
  "Track spending, budgets, accounts and net worth in one place. Free, works on your phone, and can keep everything on your device.";

export const HOME_TAGLINE = "Spending, budgets and net worth in one place.";

export const REPO_URL = "https://github.com/Aranhav/pocketflow-oss";

export interface HomeFeature {
  title: string;
  body: string;
}

export const HOME_FEATURES: HomeFeature[] = [
  {
    title: "A ledger you can search",
    body: "Record income, spending and transfers. A transfer is a single entry, so it is never counted twice.",
  },
  {
    title: "Budgets and recurring entries",
    body: "Set budgets by category and schedule the payments that repeat, such as rent or a subscription.",
  },
  {
    title: "Accounts and net worth",
    body: "Balances are worked out from your ledger, so they cannot drift. Fixed deposits, recurring deposits and SIPs are projected from their terms.",
  },
  {
    title: "Any currency",
    body: "Each account holds its own currency, and totals are shown in the one you choose. Past spending is converted at the rate on the day.",
  },
  {
    title: "Import, households and device mode",
    body: "With an account, import a Money Manager export or share a household where a child sees only their own spending. Or keep everything on your device, no account needed.",
  },
];
