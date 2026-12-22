import { describe, expect, it, vi } from "vitest";

import { metadata as calculatorsMetadata } from "@/app/calculators/layout";
import { metadata as rootMetadata } from "@/app/layout";
import { metadata as homeMetadata } from "@/app/page";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { HOME_DESCRIPTION, HOME_TITLE } from "@/lib/home-content";
import { homeJsonLd } from "@/lib/home-jsonld";
import { SITE_URL } from "@/lib/site-url";

// next/font only works under the Next compiler; the root layout needs it at import.
vi.mock("next/font/google", () => ({ Inter: () => ({ variable: "font-sans" }) }));

describe("sitemap", () => {
  it("lists the homepage and the public calculators: the hub and one page each", () => {
    expect(sitemap().map((e) => e.url)).toEqual([
      `${SITE_URL}/`,
      `${SITE_URL}/calculators`,
      ...["sip", "fd", "rd", "emi", "goal"].map((s) => `${SITE_URL}/calculators/${s}`),
    ]);
    expect(sitemap()[0]).toEqual({ url: `${SITE_URL}/`, changeFrequency: "monthly", priority: 1 });
    expect(sitemap()[1]).toEqual({ url: `${SITE_URL}/calculators`, changeFrequency: "monthly", priority: 1 });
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

  it("opts the homepage back in, with its own canonical, title and share card", () => {
    expect(homeMetadata.robots).toEqual({ index: true, follow: true });
    expect(homeMetadata.alternates?.canonical).toBe(`${SITE_URL}/`);
    expect(homeMetadata.title).toEqual({ absolute: HOME_TITLE });
    expect(HOME_TITLE.length).toBeLessThanOrEqual(60);
    expect(HOME_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect(homeMetadata.openGraph).toMatchObject({ url: `${SITE_URL}/`, title: HOME_TITLE });
    expect(homeMetadata.twitter).toMatchObject({ card: "summary_large_image" });
  });

  it("resolves relative metadata URLs against the public origin", () => {
    expect(String(rootMetadata.metadataBase)).toBe(`${SITE_URL}/`);
  });

  it("opts the calculators back in to indexing", () => {
    expect(calculatorsMetadata.robots).toEqual({ index: true, follow: true });
  });
});

describe("homepage JSON-LD", () => {
  it("names the site and the source, both published by the Kaiross parent entity", () => {
    const data = homeJsonLd();
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    const [site, source] = data["@graph"];
    expect(site["@type"]).toBe("WebSite");
    expect(site.url).toBe(`${SITE_URL}/`);
    expect(source["@type"]).toBe("SoftwareSourceCode");
    expect(source.license).toContain("MIT");
    for (const node of data["@graph"]) {
      expect(node.publisher).toEqual({
        "@type": "Organization",
        "@id": "https://kaiross.in/#organization",
        name: "Kaiross",
        url: "https://kaiross.in",
      });
    }
  });
});
