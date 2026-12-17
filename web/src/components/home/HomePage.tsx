"use client";


import Link from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { CALCULATORS } from "@/lib/calculator-content";
import { trackHomeCta } from "@/lib/home-cta";
import { HOME_DESCRIPTION, HOME_FEATURES, REPO_URL } from "@/lib/home-content";

const MAX_WIDTH = 960;
const PAD = { px: { xs: 2, sm: 3 } } as const;

// A 44px tall hit area, even for a plain text link.
const TEXT_LINK = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  color: "inherit",
  fontWeight: 600,
} as const;

/**
 * The public homepage. Server-rendered and independent of the session; AuthGate
 * decides whether a visitor gets to see it (signed-out) or is sent on to their
 * start screen (signed-in). It brings its own header and footer rather than the
 * app shell, which is built around a signed-in ledger.
 */
export function HomePage() {
  return (
    <Box sx={{ minHeight: "100dvh", bgcolor: "background.default", color: "text.primary" }}>
      <Box component="header" sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
        <Stack
          direction="row"
          sx={{ maxWidth: MAX_WIDTH, mx: "auto", ...PAD, minHeight: 64, alignItems: "center", justifyContent: "space-between" }}
        >
          <Link href="/" style={{
              display: "inline-flex",
              alignItems: "center",
              minHeight: 44,
              color: "inherit",
              textDecoration: "none",
              fontWeight: 700,
              fontSize: "1.125rem",
            }}>
            PocketFlow
          </Link>
          <Stack component="nav" aria-label="Main" direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Box component={Link} href="/calculators" sx={{ ...TEXT_LINK, px: 1 }} onClick={() => trackHomeCta("calculators", "nav")}>
              Calculators
            </Box>
            <Button component={Link} href="/sign-in" variant="outlined" onClick={() => trackHomeCta("sign_in", "nav")}>
              Sign in
            </Button>
          </Stack>
        </Stack>
      </Box>

      <Box component="main" sx={{ maxWidth: MAX_WIDTH, mx: "auto", ...PAD, py: { xs: 4, sm: 7 } }}>
        <Stack spacing={{ xs: 6, sm: 8 }}>
          <Stack component="section" spacing={2.5} sx={{ maxWidth: 640 }}>
            <Typography
              variant="h1"
              sx={{ fontSize: { xs: "2rem", sm: "2.75rem" }, lineHeight: 1.15 }}
            >
              Track your spending, budgets and net worth
            </Typography>
            <Typography sx={{ fontSize: { xs: "1.0625rem", sm: "1.1875rem" } }} color="text.secondary">
              {HOME_DESCRIPTION}
            </Typography>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <Button component={Link} href="/sign-up" variant="contained" size="large" onClick={() => trackHomeCta("sign_up", "hero")}>
                Create a free account
              </Button>
              <Button component={Link} href="/sign-in" variant="outlined" size="large" onClick={() => trackHomeCta("sign_in", "hero")}>
                Sign in
              </Button>
            </Stack>
          </Stack>

          <Stack component="section" aria-labelledby="features" spacing={2}>
            <Typography id="features" variant="h2" component="h2">
              What you can do
            </Typography>
            <Box
              sx={{
                display: "grid",
                gap: 2,
                gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(3, 1fr)" },
              }}
            >
              {HOME_FEATURES.map((f) => (
                <Card key={f.title}>
                  <CardContent>
                    <Typography variant="h3" component="h3" gutterBottom>
                      {f.title}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {f.body}
                    </Typography>
                  </CardContent>
                </Card>
              ))}
            </Box>
          </Stack>

          <Stack component="section" aria-labelledby="calculators" spacing={1.5}>
            <Typography id="calculators" variant="h2" component="h2">
              Free calculators, no account needed
            </Typography>
            <Typography color="text.secondary">
              Work out a SIP, a fixed or recurring deposit, a loan EMI or a savings goal. The sums run
              on your device and your numbers never leave it.
            </Typography>
            <Card component="nav" aria-label="Calculators" sx={{ overflow: "hidden" }}>
              {CALCULATORS.map((c, i) => (
                <Box
                  key={c.slug}
                  component={Link}
                  href={`/calculators/${c.slug}`}
                  onClick={() => trackHomeCta("calculators", "calculator_list", c.slug)}
                  sx={{
                    display: "block",
                    minHeight: 56,
                    px: 2,
                    py: 1.25,
                    color: "inherit",
                    textDecoration: "none",
                    borderTop: i === 0 ? "none" : "1px solid",
                    borderColor: "divider",
                    "&:hover": { bgcolor: "action.hover" },
                  }}
                >
                  <Typography sx={{ fontWeight: 600 }}>{c.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {c.blurb}
                  </Typography>
                </Box>
              ))}
            </Card>
          </Stack>

          <Stack component="section" aria-labelledby="open-source" spacing={1}>
            <Typography id="open-source" variant="h2" component="h2">
              Open source, and yours to self-host
            </Typography>
            <Typography color="text.secondary">
              The code is public. You can read it, or run PocketFlow on your own server with Docker.
            </Typography>
            <Box>
              <Box component="a" href={REPO_URL} sx={TEXT_LINK}>
                View the code on GitHub
              </Box>
            </Box>
          </Stack>
        </Stack>
      </Box>

      <Box component="footer" sx={{ borderTop: "1px solid", borderColor: "divider" }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={{ xs: 0, sm: 3 }}
          sx={{ maxWidth: MAX_WIDTH, mx: "auto", ...PAD, py: 2, alignItems: { sm: "center" } }}
        >
          <Stack component="nav" aria-label="Footer" direction="row" useFlexGap sx={{ flexWrap: "wrap", columnGap: 2.5 }}>
            <Box component={Link} href="/calculators" sx={TEXT_LINK} onClick={() => trackHomeCta("calculators", "footer")}>Calculators</Box>
            <Box component={Link} href="/sign-in" sx={TEXT_LINK} onClick={() => trackHomeCta("sign_in", "footer")}>Sign in</Box>
            <Box component="a" href={REPO_URL} sx={TEXT_LINK}>GitHub</Box>
            <Box component="a" href="https://kaiross.in/?utm_source=pocketflow&utm_medium=footer&utm_campaign=made_with_love" sx={TEXT_LINK}>kaiross.in</Box>
          </Stack>
        </Stack>
      </Box>
    </Box>
  );
}
