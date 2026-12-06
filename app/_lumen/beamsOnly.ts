/**
 * 3D view › No outlines: the stage, curtains, screen, trusses and lights are all still drawn and lit, but the drawn
 * lines around them (edges, stage outline, grid, the line down each beam) are hidden. Remembered on this Mac. Applies
 * to the 3D views you run the show from; the Stage page and the Plan view always show the outlines.
 */
const KEY = 'kinelight-3d-no-outlines';
const store = { on: true, loaded: false, subs: new Set<() => void>() };
const load = () => { if (store.loaded || typeof localStorage === 'undefined') return; store.loaded = true; try { const v = localStorage.getItem(KEY); if (v != null) store.on = v === '1'; } catch { /* ignore */ } };
export const beamsOnly = {
  get on() { load(); return store.on; },
  set(on: boolean) { store.loaded = true; store.on = on; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignore */ } store.subs.forEach((f) => f()); },
  subscribe(f: () => void) { store.subs.add(f); return () => { store.subs.delete(f); }; },
};

/**
 * 3D view › what dragging does: Select (click lights, as always), Turn (drag swings the camera round the point it is
 * looking at) or Slide (drag moves the camera up, down, left and right). Scroll or pinch zooms in all three. Not
 * remembered: it goes back to Select when the page is reloaded.
 * `go(view)` asks every 3D view on the page to jump to a set camera position: front, side, top, close or the whole rig.
 */
export type CamMode = 'select' | 'turn' | 'slide';
export type CamView = 'front' | 'side' | 'top' | 'close' | 'wide';
export const camViews: [CamView, string, string][] = [['wide', 'Whole rig', 'Everything in frame, from the front corner'], ['front', 'Front', 'Straight on, from the audience'], ['side', 'Side', 'From stage left, looking across'], ['top', 'Top', 'Looking down from above'], ['close', 'Close up', 'In tight on the stage']];
const cam = { mode: 'select' as CamMode, subs: new Set<() => void>(), goers: new Set<(v: CamView) => void>() };
export const camMove = {
  get mode() { return cam.mode; },
  get on() { return cam.mode !== 'select'; },
  set(mode: CamMode) { cam.mode = mode; cam.subs.forEach((f) => f()); },
  subscribe(f: () => void) { cam.subs.add(f); return () => { cam.subs.delete(f); }; },
  go(v: CamView) { cam.goers.forEach((f) => f(v)); },
  onGo(f: (v: CamView) => void) { cam.goers.add(f); return () => { cam.goers.delete(f); }; },
};
