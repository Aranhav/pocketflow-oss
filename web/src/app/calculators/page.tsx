import { CalculatorHub } from "@/components/calculators/CalculatorHub";
import { hubJsonLd, jsonLdString } from "@/lib/calculator-jsonld";

/**
 * Server wrapper for the hub: the WebApplication markup describes this page
 * only, so it lives here rather than in the layout every subpage inherits.
 */
export default function CalculatorsPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(hubJsonLd()) }}
      />
      <CalculatorHub />
    </>
  );
}
