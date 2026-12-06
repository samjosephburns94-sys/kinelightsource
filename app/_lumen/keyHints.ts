/**
 * Shortcut badges: any control whose title ends in its key — "Blackout (B)", "Fixtures (⌥4)" — gets a small badge
 * showing that key while hints are switched on (the keyboard button in the top bar). New controls are picked up as
 * they appear.
 */
const KEY = /\((⌥\d|⇧⌘[A-Z]|⌘[A-Z]|⌘G|⇧ ?Space|Space|Esc|Home|Enter|⇧?Delete|[A-Z]|[0-9]|−|\+|,|\.)\)\s*$/i;

function tag(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('[title]').forEach((el) => {
    const m = el.getAttribute('title')?.match(KEY);
    if (m) { const k = m[1].replace(/⇧ ?space/i, '⇧Space').replace(/^space$/i, 'Space'); if (el.dataset.key !== k) el.dataset.key = k; }
  });
}

export function watchKeyHints(): () => void {
  tag(document);
  let pending = 0;
  const mo = new MutationObserver(() => { if (pending) return; pending = requestAnimationFrame(() => { pending = 0; tag(document); }); });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  return () => { mo.disconnect(); if (pending) cancelAnimationFrame(pending); };
}
