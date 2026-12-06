import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { CalculatorScreen } from "@/components/calculators/tools";
import { CALCULATORS, CALCULATOR_SLUGS, DISCLAIMER, getCalculator } from "@/lib/calculator-content";
import { breadcrumbJsonLd, faqJsonLd, jsonLdString } from "@/lib/calculator-jsonld";
import { SITE_URL } from "@/lib/site-url";

/** Every calculator is known at build time; anything else is a 404, not a render. */
export const dynamicParams = false;

export function generateStaticParams() {
  return CALCULATOR_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
): Promise<Metadata> {
  const { slug } = await params;
  const page = getCalculator(slug);
  if (!page) return {};
  const url = `${SITE_URL}/calculators/${page.slug}`;
  return {
    // Absolute: the root layout would otherwise append " · PocketFlow" to a title that already ends in it.
    title: { absolute: page.title },
    description: page.description,
    // The root layout is noindex by default; the calculators opt back in.
    robots: { index: true, follow: true },
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: "PocketFlow",
      url,
      title: page.title,
      description: page.description,
      images: ["/opengraph-image"],
    },
  };
}

const GUTTER = { px: { xs: 1.5, sm: 0 } } as const;

export default async function CalculatorPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = getCalculator(slug);
  if (!page) notFound();
  const others = CALCULATORS.filter((c) => c.slug !== page.slug);

  return (
    <Stack spacing={2.5}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(faqJsonLd(page)) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd(page)) }}
      />

      <Stack spacing={1.5}>
        <CalculatorScreen tool={page.tool} title={page.h1} />
        <Typography component="p" variant="body2" color="text.secondary" sx={GUTTER}>
          {page.intro}
        </Typography>
      </Stack>

      <Card>
        <CardContent component="section" aria-labelledby="how">
          <Stack spacing={1.25}>
            <Typography id="how" variant="h2" component="h2">How it&apos;s calculated</Typography>
            <Box sx={{ overflowX: "auto" }}>
              {page.formula.map((line) => (
                <Typography
                  key={line}
                  component="p"
                  sx={{ fontFamily: "monospace", fontSize: { xs: "0.8rem", sm: "0.9rem" }, whiteSpace: "pre", py: 0.25 }}
                >
                  {line}
                </Typography>
              ))}
            </Box>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {page.variables.map((v) => (
                <Typography key={v.term} component="li" variant="body2">
                  <strong>{v.term}</strong> is {v.meaning}
                </Typography>
              ))}
            </Box>
            <Typography variant="body2" color="text.secondary">{page.assumptions}</Typography>
            <Typography variant="h3" component="h3" sx={{ pt: 0.5 }}>Worked example</Typography>
            <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
              {page.example.steps.map((s) => (
                <Typography key={s} component="li" variant="body2">{s}</Typography>
              ))}
            </Box>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent component="section" aria-labelledby="faq">
          <Stack spacing={1.5}>
            <Typography id="faq" variant="h2" component="h2">Frequently asked questions</Typography>
            {page.faqs.map((f) => (
              <Box key={f.question}>
                <Typography variant="h3" component="h3">{f.question}</Typography>
                <Typography variant="body2" color="text.secondary">{f.answer}</Typography>
              </Box>
            ))}
          </Stack>
        </CardContent>
      </Card>

      <Stack component="nav" aria-label="Other calculators" spacing={0.75} sx={GUTTER}>
        <Typography variant="h2" component="h2">Other calculators</Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {others.map((c) => (
            <Typography key={c.slug} component="li" variant="body2">
              <Link href={`/calculators/${c.slug}`} style={{ color: "inherit", fontWeight: 600 }}>
                {c.h1}
              </Link>
              {" — "}{c.blurb}
            </Typography>
          ))}
        </Box>
        <Typography variant="body2">
          <Link href="/calculators" style={{ color: "inherit" }}>All calculators</Link>
        </Typography>
      </Stack>

      <Typography variant="caption" color="text.secondary" sx={{ ...GUTTER, pb: 1 }}>
        {DISCLAIMER}
      </Typography>
    </Stack>
  );
}
