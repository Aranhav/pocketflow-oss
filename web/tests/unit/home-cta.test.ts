import { beforeEach, describe, expect, it, vi } from "vitest";

const captureEvent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog", () => ({ captureEvent }));

import { trackHomeCta } from "@/lib/home-cta";

beforeEach(() => captureEvent.mockClear());

describe("trackHomeCta", () => {
  it("emits home_cta_clicked with the cta and its location", () => {
    trackHomeCta("sign_up", "hero");
    expect(captureEvent).toHaveBeenCalledTimes(1);
    expect(captureEvent).toHaveBeenCalledWith("home_cta_clicked", { cta: "sign_up", location: "hero" });
  });

  it("includes the calculator slug when one was picked", () => {
    trackHomeCta("calculators", "calculator_list", "sip");
    expect(captureEvent).toHaveBeenCalledWith("home_cta_clicked", {
      cta: "calculators",
      location: "calculator_list",
      calculator: "sip",
    });
  });
});
