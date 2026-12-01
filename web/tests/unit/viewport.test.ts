import { describe, expect, it, vi } from "vitest";

// next/font only works inside the Next compiler.
vi.mock("next/font/google", () => ({ Inter: () => ({ variable: "" }) }));

import { viewport as calculators } from "@/app/calculators/layout";
import { viewport as root } from "@/app/layout";
import { viewport as signIn } from "@/app/sign-in/page";
import { viewport as signUp } from "@/app/sign-up/page";

describe("viewport", () => {
  it("keeps the signed-in app's shell unzoomable", () => {
    expect(root.maximumScale).toBe(1);
  });

  it("lets the public routes be pinch-zoomed", () => {
    for (const v of [calculators, signIn, signUp]) {
      expect(v.maximumScale).toBeUndefined();
      expect(v.userScalable).toBeUndefined();
    }
  });
});
