/**
 * Video effects: a stack of layers (black & white, a colour over the top, contrast, a vignette…) applied live, in
 * order, wherever a video shows — the screen output, the 3D wall, the previews, and the picture the lights take their
 * colour from. The file itself is never changed.
 *
 * Where the layers come from: a piece (or a running-order video step) can have its own; otherwise the video file's.
 */
import { activeProduction, findTrack } from './acts';
import { player } from './player';
import type { FxLayer, ShowState } from './types';

export const FX_KINDS: { kind: FxLayer['kind']; name: string; hint: string; amount: number }[] = [
  { kind: 'mono', name: 'Black & white', hint: 'Takes the colour out', amount: 1 },
  { kind: 'colour', name: 'Colour over the top', hint: 'Lays a colour over the picture', amount: 0.6 },
  { kind: 'contrast', name: 'Contrast', hint: 'Darks darker and lights lighter', amount: 0.65 },
  { kind: 'brightness', name: 'Brightness', hint: 'Lighter or darker', amount: 0.5 },
  { kind: 'saturate', name: 'Colour strength', hint: 'More or less colour', amount: 0.75 },
  { kind: 'hue', name: 'Shift colours', hint: 'Turns every colour round the colour wheel', amount: 0.5 },
  { kind: 'sepia', name: 'Old film', hint: 'Warm brown, like an old photo', amount: 1 },
  { kind: 'invert', name: 'Negative', hint: 'Turns it inside out', amount: 1 },
  { kind: 'blur', name: 'Soft focus', hint: 'Blurs the picture', amount: 0.3 },
  { kind: 'vignette', name: 'Dark edges', hint: 'Darkens towards the edges', amount: 0.6 },
  { kind: 'mirror', name: 'Mirror', hint: 'Flips it left to right', amount: 1 },
];
export const BLENDS: { id: NonNullable<FxLayer['blend']>; name: string }[] = [
  { id: 'color', name: 'Tint' }, { id: 'multiply', name: 'Multiply (darker)' }, { id: 'screen', name: 'Glow (lighter)' }, { id: 'overlay', name: 'Overlay' }, { id: 'soft-light', name: 'Soft light' },
];
export const fxName = (k: FxLayer['kind']) => FX_KINDS.find((x) => x.kind === k)?.name || k;
export const newLayer = (kind: FxLayer['kind']): FxLayer => ({ id: Date.now() + Math.floor(Math.random() * 1000), kind, amount: FX_KINDS.find((x) => x.kind === kind)?.amount ?? 1, ...(kind === 'colour' ? { color: '#3b82f6', blend: 'color' as const } : {}) });

/** The CSS / canvas filter for a layer, or '' if it isn't a filter. */
export function filterOf(l: FxLayer): string {
  const a = Math.max(0, Math.min(1, l.amount));
  switch (l.kind) {
    case 'mono': return `grayscale(${a})`;
    case 'sepia': return `sepia(${a})`;
    case 'invert': return `invert(${a})`;
    case 'brightness': return `brightness(${(a * 2).toFixed(3)})`;
    case 'contrast': return `contrast(${(a * 2).toFixed(3)})`;
    case 'saturate': return `saturate(${(a * 2).toFixed(3)})`;
    case 'hue': return `hue-rotate(${Math.round((a - 0.5) * 360)}deg)`;
    case 'blur': return `blur(${(a * 16).toFixed(1)}px)`;
    default: return '';
  }
}
/** How a layer's value reads on its slider. */
export function amountText(l: FxLayer) {
  const a = l.amount;
  if (l.kind === 'brightness' || l.kind === 'contrast' || l.kind === 'saturate') return `${Math.round(a * 200)}%`;
  if (l.kind === 'hue') return `${Math.round((a - 0.5) * 360)}°`;
  if (l.kind === 'blur') return `${(a * 16).toFixed(1)} px`;
  return `${Math.round(a * 100)}%`;
}
export const liveLayers = (ls: FxLayer[] | undefined | null) => (ls || []).filter((l) => !l.off && (l.kind === 'mirror' || l.kind === 'vignette' || (l.kind === 'colour' ? l.amount > 0.001 : !!filterOf(l))));
export const mirrored = (ls: FxLayer[] | undefined | null) => (ls || []).some((l) => !l.off && l.kind === 'mirror');

/** The layers for a piece or step id (as the player has it: pieces > 0, running-order steps < 0) and its video file. */
export function layersFor(show: ShowState, trackId: number | null | undefined, mediaId: string | null | undefined): FxLayer[] {
  if (!mediaId) return [];
  return ownLayers(show, trackId) ?? show.videoFx?.[mediaId] ?? [];
}
/** A piece's or step's own layers (missing = it uses the video file's). */
export function ownLayers(show: ShowState, trackId: number | null | undefined): FxLayer[] | undefined {
  if (trackId != null && trackId > 0) return findTrack(show, trackId)?.videoFx;
  if (trackId != null && trackId < 0) return activeProduction(show)?.lx?.find((x) => x.id === -trackId)?.videoFx;
  return undefined;
}

// The show as it is now, for the outputs that don't get it handed to them (set by the app on every change).
let current: ShowState | null = null;
/** A layers list being edited on screen: shown live on the outputs while the editor is open (for this video). */
let previewing: { mediaId: string; trackId: number | null; layers: FxLayer[] } | null = null;
export const setFxShow = (s: ShowState) => { current = s; };
/** `trackId`: the piece (> 0) or step (< 0) whose own layers are being edited, or null for the video file's. */
export const setFxPreview = (p: { mediaId: string; trackId: number | null; layers: FxLayer[] } | null) => { previewing = p; };
/** The layers for whatever the player has loaded right now. */
export function fxNow(show?: ShowState | null): FxLayer[] {
  const s = show || current, tr = player.track, id = tr?.video?.mediaId;
  if (!s || !tr || !id) return [];
  if (previewing && previewing.mediaId === id && (previewing.trackId == null ? ownLayers(s, tr.id) === undefined : previewing.trackId === tr.id)) return previewing.layers;
  return layersFor(s, tr.id, id);
}

/**
 * Lay the effects over a video on a page: `host` is an empty box placed exactly over the video (position absolute,
 * pointer-events none). Each layer is a sheet in the box, in order — a filter sheet changes everything under it, so a
 * colour laid over a black & white picture, then contrast on top, comes out just as it would in an editing program.
 */
export function applyFxDom(host: HTMLElement | null, video: HTMLElement | null, layers: FxLayer[]) {
  if (!host) return;
  const ls = liveLayers(layers).filter((l) => l.kind !== 'mirror');
  const sig = JSON.stringify(ls);
  if (video) { const m = mirrored(layers) ? 'scaleX(-1)' : ''; if (video.style.transform !== m) video.style.transform = m; fitHost(host, video); }
  if (host.dataset.fx === sig) return;
  host.dataset.fx = sig;
  const doc = host.ownerDocument;
  while (host.children.length > ls.length) host.lastElementChild!.remove();
  while (host.children.length < ls.length) host.appendChild(doc.createElement('div'));
  ls.forEach((l, i) => {
    const d = host.children[i] as HTMLDivElement, a = Math.max(0, Math.min(1, l.amount));
    const base = 'position:absolute;inset:0;pointer-events:none;';
    if (l.kind === 'colour') d.style.cssText = base + `background:${l.color || '#3b82f6'};opacity:${a};mix-blend-mode:${l.blend || 'color'}`;
    else if (l.kind === 'vignette') d.style.cssText = base + `background:radial-gradient(ellipse at center, rgba(0,0,0,0) ${Math.round(70 - a * 45)}%, rgba(0,0,0,${Math.min(1, a * 1.2).toFixed(2)}) 100%)`;
    else { const f = filterOf(l); d.style.cssText = base + `backdrop-filter:${f};-webkit-backdrop-filter:${f}`; }
  });
}

/** Put the effects box exactly over the picture itself, not the black bars round it (a video fitted inside its box). */
function fitHost(host: HTMLElement, video: HTMLElement) {
  if (video.tagName !== 'VIDEO') return;
  const v = video as HTMLVideoElement, vw = v.videoWidth, vh = v.videoHeight, r = v.getBoundingClientRect();
  if (!vw || !vh || !r.width || !r.height) return;
  const win = host.ownerDocument.defaultView; if (!win) return;
  const fit = win.getComputedStyle(v).objectFit || 'contain';
  let x = r.left, y = r.top, w = r.width, h = r.height;
  if (fit === 'contain' || fit === 'scale-down') { const k = Math.min(r.width / vw, r.height / vh); w = vw * k; h = vh * k; x += (r.width - w) / 2; y += (r.height - h) / 2; }
  let ox = 0, oy = 0;
  if (win.getComputedStyle(host).position !== 'fixed') { const par = host.offsetParent as HTMLElement | null; if (par) { const pr = par.getBoundingClientRect(); ox = pr.left + par.clientLeft - par.scrollLeft; oy = pr.top + par.clientTop - par.scrollTop; } }
  const st = host.style, px = (n: number) => `${Math.round(n * 10) / 10}px`;
  const L = px(x - ox), T = px(y - oy), W = px(w), H = px(h);
  if (st.left !== L || st.top !== T || st.width !== W || st.height !== H) { st.inset = 'auto'; st.left = L; st.top = T; st.width = W; st.height = H; }
}

/**
 * Draw a video frame with its effects onto a canvas (the 3D wall, the colour the lights take from the video). The
 * layers go on one after another, the same as on the page.
 */
let scratch: HTMLCanvasElement | null = null;
export function drawFx(ctx: CanvasRenderingContext2D, src: CanvasImageSource, w: number, h: number, layers: FxLayer[]) {
  const ls = liveLayers(layers);
  ctx.save();
  ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  if (mirrored(layers)) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, 0, 0, w, h);
  ctx.restore();
  for (const l of ls) {
    if (l.kind === 'mirror') continue;
    const a = Math.max(0, Math.min(1, l.amount));
    ctx.save();
    if (l.kind === 'colour') { ctx.globalAlpha = a; ctx.globalCompositeOperation = (l.blend || 'color') as GlobalCompositeOperation; ctx.fillStyle = l.color || '#3b82f6'; ctx.fillRect(0, 0, w, h); }
    else if (l.kind === 'vignette') { const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * (0.7 - a * 0.45) / 2, w / 2, h / 2, Math.hypot(w, h) / 2); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${Math.min(1, a * 1.2)})`); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
    else {
      // (Blur is in pixels of a full-size picture: scaled down for a small canvas.)
      const f = l.kind === 'blur' ? `blur(${(a * 16 * w / 960).toFixed(2)}px)` : filterOf(l);
      if (f) {
        if (!scratch) scratch = document.createElement('canvas');
        if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
        const s = scratch.getContext('2d')!; s.clearRect(0, 0, w, h); s.drawImage(ctx.canvas, 0, 0, w, h, 0, 0, w, h);
        ctx.clearRect(0, 0, w, h); ctx.filter = f; ctx.drawImage(scratch, 0, 0);
      }
    }
    ctx.restore();
  }
}
