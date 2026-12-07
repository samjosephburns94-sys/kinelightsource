'use client';
/**
 * Settings › Appearance › Zoom: how big everything in the Kinelight window is. In the Mac app it's the window's own
 * zoom (like ⌘+ / ⌘−, but remembered and set exactly); in a browser, the browser's ⌘+ / ⌘− does the same.
 */
type Bridge = { setZoom?: (f: number) => void; getZoom?: () => number };
const app = (): Bridge | undefined => (typeof window !== 'undefined' ? (window as unknown as { kinelight?: Bridge }).kinelight : undefined);
const KEY = 'kinelight-zoom';
export const ZOOMS = [0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.4];
export const canZoom = () => !!app()?.setZoom;
export function savedZoom() { try { const v = Number(localStorage.getItem(KEY)); return v >= 0.5 && v <= 2 ? v : 1; } catch { return 1; } }
export function currentZoom() { try { return app()?.getZoom?.() ?? savedZoom(); } catch { return savedZoom(); } }
export function setZoom(f: number) { try { localStorage.setItem(KEY, String(f)); } catch { /* not kept */ } app()?.setZoom?.(f); }
/** At start: put the window back to the zoom chosen last time. */
export function applySavedZoom() { const z = savedZoom(); if (canZoom()) app()!.setZoom!(z); }
