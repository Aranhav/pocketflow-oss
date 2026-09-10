import type { Metadata } from "next";

/**
 * The one part of the app that is worth finding from a search engine.
 *
 * The calculators need no account and no data — they are pure arithmetic on
 * numbers typed into the page — so they are readable signed out, and this
 * gives that page a title and a description of its own rather than the app's.
 * `absolute` because the root layout appends " · PocketFlow" to everything,
 * and this title already ends in the product name.
 */
/** Public origin, set at build time; a placeholder keeps local builds valid. */
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://pocketflow.example.com").replace(/\/$/, "");

export const metadata: Metadata = {
  title: { absolute: "SIP, FD, RD, EMI & Goal Calculators — PocketFlow" },
  description:
    "Free SIP, fixed deposit, recurring deposit, loan EMI and savings goal calculators. Figures update as you type, no sign-up needed.",
  alternates: { canonical: `${SITE_URL}/calculators` },
  openGraph: {
    type: "website",
    siteName: "PocketFlow",
    url: `${SITE_URL}/calculators`,
    title: "SIP, FD, RD, EMI & Goal Calculators — PocketFlow",
    description:
      "Free SIP, fixed deposit, recurring deposit, loan EMI and savings goal calculators. Figures update as you type, no sign-up needed.",
  },
};

export default function CalculatorsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
