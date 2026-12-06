'use client';
/**
 * How Kinelight looks: the background (pure black, or the original charcoal) and the accent colour used for
 * GO, active buttons, faders, the playhead fill and so on. Kept on this computer; the iPad follows it.
 */
export type Look = { bg: 'black' | 'charcoal'; accent: string };
export const accents: [string, string][] = [
  ['#ffffff', 'White'], ['#a3e635', 'Lime'], ['#38bdf8', 'Blue'], ['#22d3ee', 'Cyan'], ['#fbbf24', 'Amber'],
  ['#f97316', 'Orange'], ['#ef4444', 'Red'], ['#f472b6', 'Pink'], ['#a78bfa', 'Purple'],
];
const KEY = 'kinelight-look';
const fallback: Look = { bg: 'black', accent: '#ffffff' };

class LookStore {
  look: Look = fallback;
  version = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  /** Read the saved look and put it on the page (once, at start). */
  init() { try { this.look = { ...fallback, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* ignore */ } this.apply(); }
  set(p: Partial<Look>) {
    this.look = { ...this.look, ...p };
    try { localStorage.setItem(KEY, JSON.stringify(this.look)); } catch { /* ignore */ }
    this.apply(); this.version++; this.listeners.forEach((f) => f());
  }
  /** Black or white text on top of the accent, whichever reads better. */
  get ink() { const h = this.look.accent.replace('#', ''); const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? '#000000' : '#ffffff'; }
  /**
   * The accent dark enough to read on a light background (light mode): the accent itself if it's already dark,
   * darker if it's bright, and near-black for white (white on a light page can't be seen).
   */
  get strong() {
    const h = (/^#[0-9a-f]{6}$/i.test(this.look.accent) ? this.look.accent : fallback.accent).replace('#', '');
    const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    if (Math.min(...c) > 200) return '#1c211b';
    const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    const k = lum > 0.55 ? 0.5 : lum > 0.35 ? 0.3 : 0.1;
    return '#' + c.map((v) => Math.round(v * (1 - k)).toString(16).padStart(2, '0')).join('');
  }
  private apply() {
    if (typeof document === 'undefined') return;
    const el = document.documentElement, a = /^#[0-9a-f]{6}$/i.test(this.look.accent) ? this.look.accent : fallback.accent;
    el.dataset.bg = this.look.bg;
    el.style.setProperty('--lime', a);
    el.style.setProperty('--lime-ink', this.ink);
    el.style.setProperty('--lime-soft', a + '22');
    el.style.setProperty('--lime-strong', this.strong);
  }
}
export const look = new LookStore();
/** The accent as a hex colour, for things drawn on canvas. */
export const accentHex = () => (/^#[0-9a-f]{6}$/i.test(look.look.accent) ? look.look.accent : '#ffffff');
