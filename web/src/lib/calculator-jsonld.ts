import { HUB_DESCRIPTION, type CalculatorContent } from "@/lib/calculator-content";
import { SITE_URL } from "@/lib/site-url";

/** Built from the same strings the page renders, so the markup can never drift from the visible text. */
export function faqJsonLd(page: CalculatorContent) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: page.faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}

/** Calculators → this calculator. */
export function breadcrumbJsonLd(page: CalculatorContent) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Calculators", item: `${SITE_URL}/calculators` },
      { "@type": "ListItem", position: 2, name: page.name, item: `${SITE_URL}/calculators/${page.slug}` },
    ],
  };
}

/** WebApplication markup for the hub page only. */
export function hubJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "PocketFlow calculators",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Any",
    url: `${SITE_URL}/calculators`,
    description: HUB_DESCRIPTION,
    offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
  };
}

/** JSON for a `<script>`: `<` escaped so the data can never close the element. */
export function jsonLdString(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
