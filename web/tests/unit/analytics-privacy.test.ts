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
    expect(shell).toMatch(/className=\{\s*signedOut\s*\?\s*undefined\s*:\s*"ph-no-capture"\s*\}/);
  });

  it("<body> is blocked while the signed-in shell is mounted, so portalled dialogs and menus are too", () => {
    expect(shell).toMatch(/document\.body\.classList\.add\(\s*"ph-no-capture"\s*\)/);
    expect(shell).toMatch(/document\.body\.classList\.remove\(\s*"ph-no-capture"\s*\)/);
    expect(shell).toMatch(/if \(signedOut\) return;/);
  });

  it("AuthGate renders every authenticated route through AppShell, and nothing else is a shell", () => {
    const gate = read("components/AuthGate.tsx");
    expect(gate).toMatch(/<AppShell signedOut=\{shell === "signedOut"\}>\{children\}<\/AppShell>/);
    // The only routes rendered outside AppShell are the public screens.
    const routes = read("lib/public-routes.ts");
    expect(routes).toMatch(/PUBLIC_ROUTES\s*=\s*\[\s*"\/sign-in",\s*"\/sign-up",\s*"\/offline",?\s*\]/);
    expect(routes).toMatch(/PUBLIC_APP_ROUTES\s*=\s*\[\s*"\/calculators",?\s*\]/);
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
    for (const f of ["components/SignInView.tsx", "components/SignUpView.tsx"]) {
      const text = read(f);
      expect(text, f).toMatch(/<TextField\b[^>]*className="ph-no-capture"[^>]*label="Email"/);
      expect(text, f).toMatch(/<Alert\b[^>]*className="ph-no-capture"/);
    }
    expect(read("components/SignUpView.tsx")).toMatch(/<TextField\b[^>]*className="ph-no-capture"[^>]*label="Name"/);
  });
});

describe("calculator results are blocked from session recordings", () => {
  const page = read("components/calculators/tools.tsx");

  /** The JSX returned by `function <name>(`, up to the next top-level function. */
  const body = (name: string) => {
    const m = page.match(new RegExp(`function ${name}\\b[\\s\\S]*?(?=\\n(?:export )?(?:default )?function |$)`));
    return m?.[0] ?? "";
  };

  it.each([
    ["the headline result card (Hero)", "Hero", /<Card\b[^>]*className="ph-no-capture"/],
    ["the 'What this means' text (Meaning)", "Meaning", /<Box\b[^>]*className="ph-no-capture"/],
    ["every chart and schedule card (ChartCard)", "ChartCard", /<Card\b[^>]*className="ph-no-capture"/],
  ])("%s carries ph-no-capture", (_name, fn, pattern) => {
    expect(body(fn)).toMatch(pattern);
  });

  it("the slider drag bubble (which prints the figure) is blocked", () => {
    const slider = page.match(/<Slider\b[\s\S]*?\n\s*\/>/)?.[0] ?? "";
    expect(slider).toMatch(/className="ph-no-capture"/);
    expect(slider).toMatch(/valueLabelDisplay="auto"/);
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
    expect(src).toMatch(/maskAllInputs:\s*true/);
    expect(src).toMatch(/captureCanvas:\s*\{\s*recordCanvas:\s*false\s*\}/);
    expect(src).toMatch(/recordHeaders:\s*false/);
    expect(src).toMatch(/recordBody:\s*false/);
    expect(src).toMatch(/enable_recording_console_log:\s*false/);
  });

  it("strips query strings from recorded network URLs", () => {
    expect(src).toMatch(/maskCapturedNetworkRequestFn:\s*maskNetworkRequest/);
  });

  it("never identifies a user", () => {
    for (const f of ["lib/posthog.ts", "app/sign-in/page.tsx", "app/sign-up/page.tsx", "components/SignUpView.tsx", "lib/app-context.tsx"]) {
      expect(read(f), f).not.toMatch(/\.identify\(/);
    }
  });
});
