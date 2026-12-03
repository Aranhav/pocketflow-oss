import { describe, expect, it } from "vitest";

import * as page from "@/app/calculators/[slug]/page";
import {
  CALCULATORS, CALCULATOR_SLUGS, getCalculator, inr, slugForTool,
} from "@/lib/calculator-content";
import { breadcrumbJsonLd, faqJsonLd, hubJsonLd, jsonLdString } from "@/lib/calculator-jsonld";
import { emi, futureValueLumpsum, futureValueRecurring, requiredMonthly } from "@/lib/calc";
import { SITE_URL } from "@/lib/site-url";

const round = Math.round;
const bySlug = (slug: string) => getCalculator(slug)!;

describe("calculator content", () => {
  it("has the five slugs, each with its own analytics tool value", () => {
    expect(CALCULATOR_SLUGS).toEqual(["sip", "fd", "rd", "emi", "goal"]);
    expect(CALCULATORS.map((c) => c.tool)).toEqual(["sip", "fd", "rd", "loan", "goal"]);
  });

  it("generateStaticParams covers exactly the content slugs and unknown slugs are not rendered", () => {
    expect(page.generateStaticParams()).toEqual(CALCULATOR_SLUGS.map((slug) => ({ slug })));
    expect(page.dynamicParams).toBe(false);
  });

  it.each(CALCULATORS.map((c) => [c.slug, c] as const))("%s has complete copy", (_slug, c) => {
    for (const field of [c.name, c.blurb, c.title, c.description, c.h1, c.intro, c.assumptions]) {
      expect(field.trim().length).toBeGreaterThan(0);
    }
    expect(c.description.length).toBeLessThanOrEqual(155);
    expect(c.title).toMatch(/PocketFlow$/);
    expect(c.formula.length).toBeGreaterThan(0);
    expect(c.variables.length).toBeGreaterThan(0);
    expect(c.example.steps.length).toBeGreaterThan(0);
    expect(c.faqs.length).toBeGreaterThanOrEqual(4);
    expect(c.faqs.length).toBeLessThanOrEqual(5);
    for (const f of c.faqs) {
      expect(f.question.trim()).not.toBe("");
      expect(f.answer.trim()).not.toBe("");
    }
  });

  it("titles and descriptions are unique", () => {
    expect(new Set(CALCULATORS.map((c) => c.title)).size).toBe(CALCULATORS.length);
    expect(new Set(CALCULATORS.map((c) => c.description)).size).toBe(CALCULATORS.length);
  });

  it("maps the old ?tool= values to slugs (loan is EMI)", () => {
    expect(slugForTool("loan")).toBe("emi");
    for (const t of ["sip", "fd", "rd", "goal"]) expect(slugForTool(t)).toBe(t);
    expect(slugForTool("emi")).toBeUndefined();
    expect(slugForTool("nope")).toBeUndefined();
    expect(slugForTool(null)).toBeUndefined();
  });
});

describe("structured data", () => {
  it.each(CALCULATORS.map((c) => [c.slug, c] as const))("%s FAQPage matches the visible FAQs exactly", (_slug, c) => {
    const ld = faqJsonLd(c);
    expect(ld["@type"]).toBe("FAQPage");
    expect(ld.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(
      c.faqs.map((f) => [f.question, f.answer]),
    );
  });

  it("BreadcrumbList is Calculators then the page, with absolute URLs", () => {
    const ld = breadcrumbJsonLd(bySlug("emi"));
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld.itemListElement.map((i) => i.item)).toEqual([
      `${SITE_URL}/calculators`,
      `${SITE_URL}/calculators/emi`,
    ]);
  });

  it("serializes JSON for a script tag without a literal '<'", () => {
    const out = jsonLdString({ a: "</script><b>" });
    expect(out).not.toContain("<");
    expect(JSON.parse(out)).toEqual({ a: "</script><b>" });
  });

  it("only the hub carries WebApplication markup", () => {
    expect(hubJsonLd()["@type"]).toBe("WebApplication");
    expect(hubJsonLd().url).toBe(`${SITE_URL}/calculators`);
  });

  it("the page's metadata has an absolute title, canonical URL and indexing on", async () => {
    const meta = await page.generateMetadata({ params: Promise.resolve({ slug: "sip" }) });
    expect(meta.title).toEqual({ absolute: bySlug("sip").title });
    expect(meta.alternates?.canonical).toBe(`${SITE_URL}/calculators/sip`);
    expect(meta.robots).toEqual({ index: true, follow: true });
    expect(meta.openGraph).toMatchObject({ url: `${SITE_URL}/calculators/sip`, title: bySlug("sip").title });
  });
});

describe("worked examples match lib/calc.ts", () => {
  it("SIP", () => {
    const { inputs: i, results: r } = bySlug("sip").example;
    const value = futureValueRecurring(i.monthly, i.ratePercent, i.years * 12);
    expect(round(value)).toBe(r.value);
    expect(i.monthly * i.years * 12).toBe(r.invested);
    expect(round(value) - r.invested).toBe(r.gain);
  });

  it("FD", () => {
    const { inputs: i, results: r } = bySlug("fd").example;
    const value = futureValueLumpsum(i.principal, i.ratePercent, i.years, i.perYear);
    expect(round(value)).toBe(r.value);
    expect(round(value) - i.principal).toBe(r.interest);
    expect(round(futureValueLumpsum(i.principal, i.ratePercent, i.years, 0))).toBe(r.simpleValue);
  });

  it("RD", () => {
    const { inputs: i, results: r } = bySlug("rd").example;
    const value = futureValueRecurring(i.monthly, i.ratePercent, i.months);
    expect(round(value)).toBe(r.value);
    expect(i.monthly * i.months).toBe(r.invested);
    expect(round(value) - r.invested).toBe(r.interest);
  });

  it("EMI", () => {
    const { inputs: i, results: r } = bySlug("emi").example;
    const months = i.years * 12;
    const e = emi(i.principal, i.ratePercent, months);
    expect(round(e)).toBe(r.emi);
    expect(round(e * months)).toBe(r.totalPaid);
    expect(round(e * months - i.principal)).toBe(r.totalInterest);
  });

  it("Goal", () => {
    const { inputs: i, results: r } = bySlug("goal").example;
    const months = i.years * 12;
    const m = requiredMonthly(i.target, i.ratePercent, months);
    expect(round(m)).toBe(r.monthly);
    expect(round(m * months)).toBe(r.totalPaidIn);
    expect(round(i.target - m * months)).toBe(r.growth);
  });

  it("every quoted result appears, formatted, in the example text", () => {
    for (const c of CALCULATORS) {
      const text = c.example.steps.join("\n");
      for (const [key, value] of Object.entries(c.example.results)) {
        expect(text, `${c.slug}.${key}`).toContain(inr(value));
      }
    }
  });
});
