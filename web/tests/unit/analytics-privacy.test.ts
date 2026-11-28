import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PocketFlow is a finance app and session recordings are on by default. posthog-js blocks
 * any element carrying `ph-no-capture` from recordings (and from autocapture), so the whole
 * signed-in app is blocked at its outermost container rather than element by element, and
 * anything derived from numbers typed into a calculator is blocked too. Source-level on
 * purpose: it fails the moment someone drops the class, or adds an authenticated layout or
 * a portal without it.
 */
const SRC = path.resolve(__dirname, "../../src");
const read = (rel: string) => readFileSync(path.resolve(SRC, rel), "utf8");

describe("the signed-in app is blocked from session recordings", () => {
  const shell = read("components/AppShell.tsx");

  it("the app shell root carries ph-no-capture whenever it is the signed-in shell", () => {
    expect(shell).toContain('className={signedOut ? undefined : "ph-no-capture"}');
  });

  it("<body> is blocked while the signed-in shell is mounted, so portalled dialogs and menus are too", () => {
    expect(shell).toContain('document.body.classList.add("ph-no-capture")');
    expect(shell).toContain('document.body.classList.remove("ph-no-capture")');
    expect(shell).toMatch(/if \(signedOut\) return;/);
  });

  it("AuthGate renders every authenticated route through AppShell, and nothing else is a shell", () => {
    const gate = read("components/AuthGate.tsx");
    expect(gate).toContain("<AppShell>{children}</AppShell>");
    // The only routes rendered outside AppShell are the public screens.
    expect(gate).toContain('const PUBLIC_ROUTES = ["/sign-in", "/sign-up", "/offline"];');
    expect(gate).toContain('const PUBLIC_APP_ROUTES = ["/calculators"];');
  });

  it("no route defines its own layout other than the (public) calculators one", () => {
    const layouts: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/^(layout|template)\.tsx$/.test(e.name)) layouts.push(path.relative(SRC, p));
      }
    };
    walk(path.resolve(SRC, "app"));
    expect(layouts.sort()).toEqual(["app/calculators/layout.tsx", "app/layout.tsx"]);
  });

  it("the sign-in and sign-up screens block the email, name and error elements", () => {
    for (const f of ["app/sign-in/page.tsx", "app/sign-up/page.tsx"]) {
      const text = read(f);
      expect(text, f).toMatch(/className="ph-no-capture"\s+label="Email"/);
      expect(text, f).toContain('<Alert severity="error" className="ph-no-capture">');
    }
    expect(read("app/sign-up/page.tsx")).toMatch(/className="ph-no-capture"\s+label="Name"/);
  });
});

describe("calculator results are blocked from session recordings", () => {
  const page = read("app/calculators/page.tsx");

  it.each([
    ["the headline result card (Hero)", '<Card className="ph-no-capture">\n      <CardContent sx={{ py: 2'],
    ["the 'What this means' text (Meaning)", '<Box className="ph-no-capture" sx={{ px: { xs: 1.5, sm: 0 } }}>\n      <Typography variant="h3"'],
    ["every chart and schedule card (ChartCard)", 'function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {\n  return (\n    <Card className="ph-no-capture">'],
  ])("%s carries ph-no-capture", (_name, snippet) => {
    expect(page).toContain(snippet);
  });

  it("the slider drag bubble (which prints the figure) is blocked", () => {
    expect(page).toMatch(/className="ph-no-capture"\s+valueLabelDisplay="auto"/);
  });

  it("every chart renders inside a blocked ChartCard", () => {
    // LineChart is used by GrowthChart and the loan balance chart; both sit in <ChartCard>.
    const charts = page.match(/<LineChart\b/g)?.length ?? 0;
    const inCards = page.match(/<ChartCard\b[\s\S]*?<\/ChartCard>/g) ?? [];
    const rendered = inCards.reduce(
      (n, block) => n + (block.match(/<LineChart\b|<GrowthChart\b/g)?.length ?? 0),
      0,
    );
    // Two <LineChart> elements (GrowthChart's and the loan balance chart); five uses inside cards.
    expect(charts).toBe(2);
    expect(rendered).toBe(5);
  });
});

describe("recording is configured explicitly", () => {
  const src = read("lib/posthog.ts");

  it("masks inputs and switches off canvas, network headers and bodies, and console log", () => {
    expect(src).toContain("maskAllInputs: true");
    expect(src).toContain("captureCanvas: { recordCanvas: false }");
    expect(src).toContain("recordHeaders: false");
    expect(src).toContain("recordBody: false");
    expect(src).toContain("enable_recording_console_log: false");
  });

  it("strips query strings from recorded network URLs", () => {
    expect(src).toContain("maskCapturedNetworkRequestFn: maskNetworkRequest");
  });

  it("never identifies a user", () => {
    for (const f of ["lib/posthog.ts", "app/sign-in/page.tsx", "app/sign-up/page.tsx", "lib/app-context.tsx"]) {
      expect(read(f), f).not.toMatch(/\.identify\(/);
    }
  });
});
