"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps the focused field above the on-screen keyboard.
 *
 * A phone keyboard does not shrink the window — it covers it. The browser
 * shortens `visualViewport` instead, so a dialog laid out against
 * `window.innerHeight` happily puts the field you just tapped underneath the
 * keys. Payee and Notes sit at the bottom of the add form and were exactly
 * where that landed.
 *
 * Two things fix it: pad the scroll area by however much the keyboard covers,
 * so the last row can still be scrolled to; and scroll the focused element
 * into view once the keyboard has finished animating in.
 *
 * Returns a ref to attach to the dialog's scrolling element.
 */
export function useKeyboardAware(open: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const node = ref.current;
    if (!node) return;

    const viewport = window.visualViewport;

    /** How much of the layout viewport the keyboard is currently covering. */
    const keyboardInset = () =>
      viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;

    const reveal = (target: Element | null) => {
      if (!target || !node.contains(target)) return;
      // "center" rather than "nearest": a field flush against the keyboard is
      // technically visible, but you cannot see what you are typing under it.
      target.scrollIntoView({ block: "center", behavior: "smooth" });
    };

    const applyInset = () => {
      const inset = keyboardInset();
      node.style.paddingBottom = inset > 0 ? `${inset}px` : "";
      if (inset > 0) reveal(document.activeElement);
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (!target || !node.contains(target)) return;
      // The keyboard animates in over roughly a quarter second; scrolling
      // before it lands measures the old viewport and undershoots.
      window.setTimeout(() => reveal(target), 300);
    };

    node.addEventListener("focusin", onFocusIn);
    viewport?.addEventListener("resize", applyInset);
    viewport?.addEventListener("scroll", applyInset);

    return () => {
      node.removeEventListener("focusin", onFocusIn);
      viewport?.removeEventListener("resize", applyInset);
      viewport?.removeEventListener("scroll", applyInset);
      node.style.paddingBottom = "";
    };
  }, [open]);

  return ref;
}
