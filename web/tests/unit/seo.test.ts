import { describe, expect, it, vi } from "vitest";

import { metadata as calculatorsMetadata } from "@/app/calculators/layout";
import { metadata as rootMetadata } from "@/app/layout";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "@/lib/site-url";

// next/font only works under the Next compiler; the root layout needs it at import.
vi.mock("next/font/google", () => ({ Inter: () => ({ variable: "font-sans" }) }));

describe("sitemap", () => {
  it("lists only the public calculators: the hub and one page each", () => {
    expect(sitemap().map((e) => e.url)).toEqual([
      `${SITE_URL}/calculators`,
      ...["sip", "fd", "rd", "emi", "goal"].map((s) => `${SITE_URL}/calculators/${s}`),
    ]);
    expect(sitemap()[0]).toEqual({ url: `${SITE_URL}/calculators`, changeFrequency: "monthly", priority: 1 });
  });
});

describe("robots", () => {
  it("lets crawlers reach every page (so they see the noindex) and points at the sitemap", () => {
    const out = robots();
    const rule = Array.isArray(out.rules) ? out.rules[0] : out.rules;
    expect(rule.allow).toBe("/");
    expect(rule.disallow).toBeUndefined();
    expect(out.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
  });
});

describe("page robots metadata", () => {
  it("is noindex by default in the root layout", () => {
    expect(rootMetadata.robots).toEqual({ index: false, follow: true });
  });

  it("opts the calculators back in to indexing", () => {
    expect(calculatorsMetadata.robots).toEqual({ index: true, follow: true });
  });
});
