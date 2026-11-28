/**
 * Runs `cb` once, on the visitor's first real interaction. Deliberately no
 * timer or idle callback: Lighthouse/PageSpeed and most bots never interact,
 * so a timed load would count their runs as real visitors.
 */
// No `scroll`: scroll restoration and anchor jumps fire it without any real
// interaction, and touchstart/wheel/keydown/pointerdown already cover scrolling.
const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

export function onFirstInteraction(cb: () => void, target: EventTarget = window): () => void {
  const options = { once: true, passive: true, capture: true };
  let fired = false;

  function cleanup() {
    for (const type of INTERACTION_EVENTS) target.removeEventListener(type, handler, options);
  }

  function handler() {
    if (fired) return;
    fired = true;
    cleanup();
    cb();
  }

  for (const type of INTERACTION_EVENTS) target.addEventListener(type, handler, options);
  return cleanup;
}
