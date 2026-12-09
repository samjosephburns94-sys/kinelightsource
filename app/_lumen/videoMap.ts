'use client';
/**
 * Video mapping: lights placed on the video (Video mapping page) take their colour from the part of the picture they
 * sit on, live, as the piece's video plays. The Video fader on Control fades it in over the cues.
 *
 * A hidden copy of the loaded piece's video, kept in time with the track, is drawn small (64 × 36) ~25 times a second;
 * each light averages the pixels in its circle. The result goes to the engine as target values for the light's colour
 * channels (RGB / RGBW / CMY), which the engine mixes in by the Video fader. Colour-wheel-only lights are left alone.
 */
import { drawFx, fxNow } from './videoFx';
import { mediaUrl } from './media';
import { player } from './player';
import { VideoCopy } from './videoSync';
import { caps } from './roles';
import type { Engine } from './engine';
import type { Fixture, ShowState, VideoMap } from './types';

export const W = 64, H = 36;
export type Rgb = [number, number, number];

/** The light's colour channels for an RGB colour (0..1), as [channel, value 0..255] pairs. */
function colourChannels(f: Fixture, [r, g, b]: Rgb): [number, number][] {
  const c = caps(f), out: [number, number][] = [];
  const set = (role: string, v: number) => (c.color as Record<string, number[] | undefined>)[role]?.forEach((i) => out.push([i, Math.round(Math.max(0, Math.min(1, v)) * 255)]));
  if (c.color.cyan || c.color.magenta || c.color.yellow) { set('cyan', 1 - r); set('magenta', 1 - g); set('yellow', 1 - b); if (!c.hasRGB) return out; }
  if (c.hasRGB) {
    if (c.color.white) { const w = Math.min(r, g, b); set('white', w); set('red', r - w); set('green', g - w); set('blue', b - w); }
    else { set('red', r); set('green', g); set('blue', b); }
    set('amber', 0); set('lime', 0); set('uv', 0);
  } else if (c.color.white) set('white', Math.max(r, g, b));
  return out;
}
/** Can this light take a colour from the video? */
export const canMap = (f: Fixture) => { const c = caps(f); return c.hasRGB || !!(c.color.cyan || c.color.magenta || c.color.yellow); };

class VideoMapper {
  private video: HTMLVideoElement | null = null;
  /** This sampler's own copy of the loaded video, kept on the right file and in step (videoSync). */
  private copy: VideoCopy | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private engines: Engine[] = [];
  private getShow: () => ShowState = () => ({}) as ShowState;
  private smooth = new Map<number, Rgb>();
  /** Each mapped light's colour right now (0..1), for the page's markers. */
  readonly colours = new Map<number, Rgb>();
  /** The small frame, for the page's live picture. */
  frame: ImageData | null = null;
  hasPicture = false;
  private listeners = new Set<() => void>();
  version = 0;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };

  start(engines: Engine[], getShow: () => ShowState) {
    this.engines = engines; this.getShow = getShow;
    if (this.timer || typeof document === 'undefined') return;
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    this.video = v; this.copy = new VideoCopy(v, mediaUrl);
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.timer = setInterval(() => this.tick(), 40);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; this.clear(); }

  private clear() { for (const e of this.engines) e.videoColour.clear(); this.colours.clear(); this.smooth.clear(); }

  private tick() {
    const v = this.video!, show = this.getShow(), map: VideoMap | undefined = show.videoMap;
    const tr0 = player.track;
    // A running-order video (a holding slide, say) with the mapping at nothing isn't played here at all — one copy
    // fewer of a big video to keep going — unless the Video map page is open and showing the picture.
    const idle = !!tr0 && tr0.id < 0 && !((map?.amount ?? 0) > 0.001) && !this.listeners.size;
    const tr = idle ? null : tr0, id = tr?.video?.mediaId || '';
    const want = tr ? player.time - (tr.audio ? tr.videoOffset || 0 : 0) : 0;
    const loops = !!tr && player.loop && !tr.audio && !(player.start > 0) && player.end === Infinity;
    // Only ever the loaded video's own picture: while a new one is being fetched or opened there is no picture (the
    // lights keep their programmed colours) — never the colours of whatever played before it.
    const ready = this.copy!.look(id, want, player.playing, loops ? player.duration : 0) && v.readyState >= 2;
    if (ready && this.ctx) {
      try { drawFx(this.ctx, v, W, H, fxNow(show)); this.frame = this.ctx.getImageData(0, 0, W, H); this.hasPicture = true; } catch { this.frame = null; this.hasPicture = false; }
    } else { this.frame = null; this.hasPicture = false; }
    // Nothing mapped, or no picture: the lights keep their programmed colours.
    if (!map?.points.length || !this.frame) { if (this.colours.size || this.engines.some((e) => e.videoColour.size)) this.clear(); this.emit(); return; }
    const k = Math.max(0, Math.min(0.95, map.smooth ?? 0.5)), boost = map.boost ?? 0.3, black = map.black ?? 0.06;
    const byFixture = new Map(show.fixtures.map((f) => [f.id, f]));
    const seen = new Set<number>();
    for (const p of map.points) {
      const f = byFixture.get(p.fixtureId); if (!f || !canMap(f)) continue;
      let rgb = sample(this.frame, p.x, p.y, p.size);
      rgb = saturate(rgb, boost);
      const lum = Math.max(rgb[0], rgb[1], rgb[2]);
      const prev = this.smooth.get(f.id);
      const s: Rgb = prev ? [prev[0] * k + rgb[0] * (1 - k), prev[1] * k + rgb[1] * (1 - k), prev[2] * k + rgb[2] * (1 - k)] : rgb;
      this.smooth.set(f.id, s); this.colours.set(f.id, s); seen.add(f.id);
      // Colour only: scaled up to full so the cue's dimmer decides brightness — unless the video's brightness is followed.
      const top = Math.max(s[0], s[1], s[2]);
      const pure: Rgb = top > 0.001 ? [s[0] / top, s[1] / top, s[2] / top] : [0, 0, 0];
      // Below the black level the light keeps the cue's colour (no muddy browns); with brightness followed, it goes dark.
      const entry = { ch: lum < black ? [] : colourChannels(f, pure), lum: lum < black ? 0 : Math.min(1, top) };
      for (const e of this.engines) e.videoColour.set(f.id, entry);
    }
    for (const fid of [...this.colours.keys()]) if (!seen.has(fid)) { this.colours.delete(fid); this.smooth.delete(fid); for (const e of this.engines) e.videoColour.delete(fid); }
    this.emit();
  }
  private emit() { this.version++; this.listeners.forEach((f) => f()); }
}

/** Average colour (0..1) in a circle at x, y (0..1) of `size` (0..1 of the width). */
export function sample(img: ImageData, x: number, y: number, size: number): Rgb {
  const r = Math.max(0.5, (size * W) / 2), cx = x * W, cy = y * H;
  let R = 0, G = 0, B = 0, n = 0;
  for (let py = Math.max(0, Math.floor(cy - r)); py <= Math.min(H - 1, Math.ceil(cy + r)); py++) {
    for (let px = Math.max(0, Math.floor(cx - r)); px <= Math.min(W - 1, Math.ceil(cx + r)); px++) {
      if ((px + 0.5 - cx) ** 2 + (py + 0.5 - cy) ** 2 > r * r + 0.5) continue;
      const o = (py * W + px) * 4; R += img.data[o]; G += img.data[o + 1]; B += img.data[o + 2]; n++;
    }
  }
  return n ? [R / n / 255, G / n / 255, B / n / 255] : [0, 0, 0];
}
/** Push a colour away from grey (video colours look washed out on LEDs). */
export function saturate([r, g, b]: Rgb, amount: number): Rgb {
  const m = (r + g + b) / 3, k = 1 + amount * 1.5;
  return [r, g, b].map((x) => Math.max(0, Math.min(1, m + (x - m) * k))) as Rgb;
}

export const videoMapper = new VideoMapper();
