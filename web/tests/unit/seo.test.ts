import { describe, expect, it } from "vitest";

import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "@/lib/site-url";

describe("sitemap", () => {
  it("lists only the public calculators page", () => {
    expect(sitemap()).toEqual([
      { url: `${SITE_URL}/calculators`, changeFrequency: "monthly", priority: 1 },
    ]);
  });
});

describe("robots", () => {
  it("allows the calculators, blocks the signed-in app and points at the sitemap", () => {
    const out = robots();
    const rule = Array.isArray(out.rules) ? out.rules[0] : out.rules;
    expect(rule.allow).toContain("/calculators");
    expect(rule.allow).toContain("/");
    for (const route of ["/dashboard", "/transactions", "/settings", "/offline"]) {
      expect(rule.disallow).toContain(route);
    }
    expect(out.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
  });
});
