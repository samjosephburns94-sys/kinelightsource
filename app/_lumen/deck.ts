'use client';
/**
 * Elgato Stream Deck + (USB 0fd9:0084): 8 LCD keys (4 × 2, 120 px), an 800 × 100 touch strip, and four dials that turn
 * and press. Driven straight over USB HID (WebHID) with Elgato's own protocol (the same one @elgato-stream-deck/core uses):
 *
 *   key picture      output report 2: 07 · key · last · length LE16 · part LE16 · JPEG (1024-byte reports, no flip)
 *   strip picture    output report 2: 0C · x · y · width · height (LE16) · last · part LE16 · length LE16 · JPEG
 *   brightness       feature report 3: 08 · percent          back to the Elgato logo: feature report 3: 02
 *   input report 1:  [0] 00 keys — byte 3 + n is key n down (1) / up (0)
 *                    [0] 02 touch strip — [3] 1 tap · 2 hold · 3 swipe; x, y LE16 at 5, 7; a swipe ends at 9, 11
 *                    [0] 03 dials — [3] 00 press: byte 4 + n down / up · 01 turn: byte 4 + n signed clicks
 *
 * Kinelight shows the loaded piece on the touch strip (waveform, cues, playhead) with what each dial does under it.
 * Dial 1 zooms the track, dial 2 scrubs, dial 3 is the grand master, dial 4 the sound. Keys show what they do and
 * light up when it's on. Everything can be changed in Settings. Elgato's Stream Deck app must be closed: only one
 * program can drive the deck.
 */
import { targetLight } from './apc';
import type { Kinelight } from './context';
import { perform, targetLabel, type MidiTarget } from './midi';
import { outputs } from './outputs';
import { player } from './player';
import { sfxConfig } from './sfx';
import { smpte } from './timeline';
import { drawWave, waveNow } from './waveform';
import { houseOf } from './house';

type RGB = [number, number, number];
/** Relative actions a dial can do (turning), on top of any fader-type action. */
export type KnobTurn = { t: 'stripZoom' } | { t: 'scrub' } | { t: 'fader'; target: MidiTarget };
export type DeckLayout = {
  keys: (MidiTarget | null)[];
  knobs: { turn: KnobTurn | null; press: MidiTarget | null }[];
  brightness: number;
  /** The touch strip takes taps, swipes and holds (off: it only shows the track). */
  touch?: boolean;
};

export const KEYS = 8, DIALS = 4;
export const defaultDeckLayout = (): DeckLayout => ({
  keys: [{ t: 'go' }, { t: 'back' }, { t: 'blackout' }, { t: 'tap' }, { t: 'recordCue' }, { t: 'clear' }, { t: 'highlight' }, { t: 'fxStop' }],
  knobs: [
    { turn: { t: 'stripZoom' }, press: null },
    { turn: { t: 'scrub' }, press: null },
    { turn: { t: 'fader', target: { t: 'grandMaster' } }, press: { t: 'blackout' } },
    { turn: { t: 'fader', target: { t: 'soundLevel' } }, press: { t: 'soundMute' } },
  ],
  brightness: 80,
  touch: true,
});
export const knobTurnLabel = (L: Kinelight, k: KnobTurn | null) => (!k ? 'Nothing' : k.t === 'stripZoom' ? 'Zoom the track' : k.t === 'scrub' ? 'Scrub the track' : targetLabel(L, k.target));
/** What a dial does when pressed and nothing else is set. */
export const defaultPressLabel = (i: number) => (i === 0 ? 'Follow the playhead' : i === 1 ? 'Play / pause' : 'Nothing');

const LAYOUT_KEY = 'kinelight-streamdeck-plus';
const load = (): DeckLayout => {
  try {
    const v = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null') as Partial<DeckLayout> | null;
    const d = defaultDeckLayout();
    if (!v) return d;
    return { keys: Array.from({ length: KEYS }, (_, i) => (v.keys?.[i] !== undefined ? v.keys[i] : d.keys[i])), knobs: Array.from({ length: DIALS }, (_, i) => v.knobs?.[i] || d.knobs[i]), brightness: v.brightness ?? d.brightness, touch: v.touch ?? true };
  } catch { return defaultDeckLayout(); }
};
const keep = (v: unknown) => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(v)); } catch { /* ignore */ } };

const VENDOR = 0x0fd9, PRODUCT = 0x0084;
const KEY_PX = 120, STRIP_W = 800, STRIP_H = 100, ZONE_W = STRIP_W / DIALS, LABEL_H = 26, PACKET = 1024;

type HIDReportInfo = { reportId?: number; items?: { reportSize?: number; reportCount?: number }[] };
type HIDDeviceLike = {
  opened: boolean; productName: string; vendorId: number; productId: number;
  collections?: { featureReports?: HIDReportInfo[] }[];
  open: () => Promise<void>; close: () => Promise<void>;
  sendReport: (id: number, data: BufferSource) => Promise<void>;
  sendFeatureReport: (id: number, data: BufferSource) => Promise<void>;
  addEventListener: (t: 'inputreport', fn: (e: { reportId: number; data: DataView }) => void) => void;
  removeEventListener: (t: 'inputreport', fn: (e: { reportId: number; data: DataView }) => void) => void;
};
type HIDLike = { requestDevice: (o: { filters: object[] }) => Promise<HIDDeviceLike[]>; getDevices: () => Promise<HIDDeviceLike[]>; addEventListener: (t: string, fn: (e: { device: HIDDeviceLike }) => void) => void };
const hid = (): HIDLike | undefined => (typeof navigator === 'undefined' ? undefined : (navigator as unknown as { hid?: HIDLike }).hid);
const isPlus = (d: HIDDeviceLike) => d.vendorId === VENDOR && d.productId === PRODUCT;

class Deck {
  layout: DeckLayout = load();
  device: HIDDeviceLike | null = null;
  error = '';
  /** The last thing the deck sent, in words (to check it's talking). */
  last = '';
  /** The touch strip's view of the track: seconds across and where it starts (null = follow the playhead). */
  view = { span: 30, start: null as number | null };
  version = 0;
  private listeners = new Set<() => void>();
  private getL: (() => Kinelight) | null = null;
  private sentKeys = new Map<number, string>();
  private sentLabels = '';
  /** Reused drawing surfaces, and the whole track's waveform drawn once at the strip's zoom. */
  private surfaces = new Map<string, HTMLCanvasElement>();
  private waveCache: { key: string; c: HTMLCanvasElement; pxPerSec: number } | null = null;
  private busy = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private keyDown: boolean[] = Array(KEYS).fill(false);
  private dialDown: boolean[] = Array(DIALS).fill(false);
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  emit() { this.version++; this.listeners.forEach((f) => f()); }
  get supported() { return !!hid(); }
  get connected() { return !!this.device?.opened; }
  setLayout(fn: (l: DeckLayout) => DeckLayout) { this.layout = fn(this.layout); keep(this.layout); this.redraw(); this.emit(); }
  isKeyDown(i: number) { return this.keyDown[i]; }

  /** Use the Kinelight show (called once from the app). Reconnects a deck that was allowed before. */
  attach(getL: () => Kinelight) {
    this.getL = getL;
    const h = hid(); if (!h) return;
    void h.getDevices().then((list) => { const d = list.find(isPlus); if (d) void this.open(d); });
    h.addEventListener('connect', (e) => { if (!this.connected && isPlus(e.device)) void this.open(e.device); });
    h.addEventListener('disconnect', (e) => { if (e.device === this.device) { this.stopTimer(); this.device = null; this.last = ''; this.emit(); } });
  }
  /** Ask for the deck (Chrome shows a list; the Kinelight app picks it by itself). */
  async connect() {
    const h = hid(); if (!h) { this.error = 'No USB HID here — use the Kinelight app or Chrome'; this.emit(); return; }
    try {
      const [d] = await h.requestDevice({ filters: [{ vendorId: VENDOR, productId: PRODUCT }] });
      if (d) await this.open(d); else { this.error = 'No Stream Deck + chosen'; this.emit(); }
    } catch (e) { this.error = e instanceof Error ? e.message : 'Could not open the Stream Deck'; this.emit(); }
  }
  async open(d: HIDDeviceLike) {
    try {
      if (!d.opened) await d.open();
      if (this.device && this.device !== d) this.device.removeEventListener('inputreport', this.onInput);
      this.device = d; this.error = '';
      d.removeEventListener('inputreport', this.onInput);
      d.addEventListener('inputreport', this.onInput);
      this.keyDown.fill(false); this.dialDown.fill(false);
      await this.brightness(this.layout.brightness);
      this.redraw();
      this.stopTimer();
      this.timer = setInterval(() => void this.draw(), 33);
      this.emit();
    } catch (e) {
      this.error = (e instanceof Error ? e.message : 'Could not open the Stream Deck') + ' — is Elgato\'s Stream Deck app still open? Quit it and try again.';
      this.emit();
    }
  }
  private stopTimer() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  async disconnect() {
    this.stopTimer();
    const d = this.device; this.device = null;
    if (d) { try { d.removeEventListener('inputreport', this.onInput); await this.feature(0x03, [0x02]); await d.close(); } catch { /* gone */ } }
    this.emit();
  }
  async setBrightness(pct: number) { this.layout = { ...this.layout, brightness: Math.round(pct) }; keep(this.layout); this.emit(); if (this.connected) await this.brightness(pct); }

  // ---------- sending ----------
  private q: Promise<void> = Promise.resolve();
  /** One output report: the buffer's first byte is the report id, the rest is sent. */
  private send(buf: Uint8Array<ArrayBuffer>) {
    const d = this.device; if (!d?.opened) return Promise.resolve();
    this.q = this.q.then(() => d.sendReport(buf[0], buf.subarray(1))).catch(() => { /* unplugged */ });
    return this.q;
  }
  /** A feature report, padded to the length the deck says it takes. */
  private feature(id: number, bytes: number[]) {
    const d = this.device; if (!d?.opened) return Promise.resolve();
    const info = d.collections?.flatMap((c) => c.featureReports || []).find((r) => r.reportId === id);
    const bits = info?.items?.reduce((s, it) => s + (it.reportSize ?? 0) * (it.reportCount ?? 0), 0) ?? 0;
    const buf = new Uint8Array(bits ? Math.ceil(bits / 8) : 31); buf.set(bytes.slice(0, buf.length));
    this.q = this.q.then(() => d.sendFeatureReport(id, buf)).catch(() => { /* unplugged */ });
    return this.q;
  }
  private brightness(pct: number) { return this.feature(0x03, [0x08, Math.max(0, Math.min(100, Math.round(pct)))]); }
  /** A JPEG on key 0–7 (top row 0–3 left to right, then the bottom row). */
  private async keyImage(key: number, jpeg: Uint8Array) {
    const H = 8, MAX = PACKET - H;
    for (let part = 0, off = 0; off < jpeg.length; part++) {
      const n = Math.min(MAX, jpeg.length - off), b = new Uint8Array(PACKET);
      b[0] = 0x02; b[1] = 0x07; b[2] = key; b[3] = off + n >= jpeg.length ? 1 : 0;
      b[4] = n & 0xff; b[5] = n >> 8; b[6] = part & 0xff; b[7] = part >> 8;
      b.set(jpeg.subarray(off, off + n), H); off += n;
      await this.send(b);
    }
  }
  /** A JPEG on part of the touch strip. */
  private async stripImage(x: number, y: number, w: number, h: number, jpeg: Uint8Array) {
    const H = 16, MAX = PACKET - H, v = (b: Uint8Array, at: number, n: number) => { b[at] = n & 0xff; b[at + 1] = (n >> 8) & 0xff; };
    for (let part = 0, off = 0; off < jpeg.length; part++) {
      const n = Math.min(MAX, jpeg.length - off), b = new Uint8Array(PACKET);
      b[0] = 0x02; b[1] = 0x0c; v(b, 2, x); v(b, 4, y); v(b, 6, w); v(b, 8, h);
      b[10] = off + n >= jpeg.length ? 1 : 0; v(b, 11, part); v(b, 13, n);
      b.set(jpeg.subarray(off, off + n), H); off += n;
      await this.send(b);
    }
  }

  // ---------- drawing ----------
  private canvas(w: number, h: number, name?: string) {
    const k = name ? `${name}:${w}x${h}` : '';
    const had = k ? this.surfaces.get(k) : null; if (had) return had;
    const c = document.createElement('canvas'); c.width = w; c.height = h; if (k) this.surfaces.set(k, c); return c;
  }
  private jpeg(c: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
    return new Promise((res) => c.toBlob((b) => { void b!.arrayBuffer().then((a) => res(new Uint8Array(a))); }, 'image/jpeg', quality));
  }
  private keyFace(L: Kinelight, i: number): { sig: string; paint: (g: CanvasRenderingContext2D) => void } {
    const x = this.layout.keys[i];
    if (!x) return { sig: 'none', paint: (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, KEY_PX, KEY_PX); } };
    const beat = ((((performance.now() - L.tempo.anchor) / 60000) * L.tempo.bpm) % 1 + 1) % 1;
    const c = targetLight(L, x, { pulse: 0.55 + 0.45 * Math.cos(beat * Math.PI * 2), blink: Math.floor(performance.now() / 300) % 2 === 0, onBeat: beat < 0.2 }, this.keyDown[i]);
    const lit = Math.max(...c) > 0.5, label = targetLabel(L, x).replace(/ on \/ off$/, '').replace(/^Group fader \d+ · /, '');
    const col = c.map((v) => Math.round(Math.min(1, v) * 255));
    return {
      sig: `${label}|${col.join(',')}`,
      paint: (g) => {
        g.fillStyle = lit ? `rgb(${col.join(',')})` : '#0b0b0b'; g.fillRect(0, 0, KEY_PX, KEY_PX);
        if (!lit) { g.strokeStyle = `rgb(${col.map((v) => Math.min(255, v * 3 + 40)).join(',')})`; g.lineWidth = 4; g.strokeRect(4, 4, KEY_PX - 8, KEY_PX - 8); }
        g.fillStyle = lit && (col[0] + col[1] + col[2]) > 380 ? '#000' : '#fff';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        const lines: string[] = [];
        for (const w of label.split(' ')) { const cur = lines[lines.length - 1]; if (cur && (cur + ' ' + w).length <= 10) lines[lines.length - 1] = cur + ' ' + w; else lines.push(w); }
        const n = Math.min(4, lines.length), fs = n > 3 ? 16 : n > 2 ? 19 : 23;
        g.font = `bold ${fs}px system-ui, -apple-system, sans-serif`;
        lines.slice(0, 4).forEach((ln, k) => g.fillText(ln, KEY_PX / 2, KEY_PX / 2 + (k - (n - 1) / 2) * (fs + 4)));
      },
    };
  }
  /** Under each dial on the strip: what it does, and where a fader is now. */
  private dialText(L: Kinelight, i: number): string {
    const k = this.layout.knobs[i]?.turn;
    if (!k) return '—';
    if (k.t === 'stripZoom') return `Zoom · ${this.view.span < 10 ? this.view.span.toFixed(1) : Math.round(this.view.span)}s`;
    if (k.t === 'scrub') return player.track ? `Scrub · ${player.playing ? '▶' : '❚❚'}` : 'Scrub';
    const v = faderValue(L, k.target), name = targetLabel(L, k.target).replace(/^Group fader \d+ · /, '').replace(/ level$/i, '');
    return v == null ? name : `${name} · ${Math.round(v * 100)}%`;
  }
  /**
   * The touch strip: the piece's waveform and its events (a still picture that turns a page when the playhead nears
   * the right-hand side), the playhead moving over it, and the dials' labels along the bottom. Only the few pixels
   * round the playhead are sent as it moves, so it glides instead of the whole strip being sent again and again.
   */
  private pageStart: number | null = null;
  private stripView() {
    const tr = player.track, dur = Math.max(1, player.duration || tr?.duration || 1);
    const span = Math.min(dur, Math.max(2, this.view.span)), t = player.time;
    if (this.view.start != null && player.playing && (t < this.view.start || t > this.view.start + span)) this.view = { ...this.view, start: null };
    // Following the playhead: it stays in the middle and the track slides under it (blank before the start / after
    // the end). Swiped away: the view stays where it was put.
    const following = this.view.start == null;
    const start = following ? t - span / 2 : Math.max(0, Math.min(dur - span, this.view.start!));
    this.pageStart = following ? start : null;
    return { tr, dur, span, start, t, following };
  }
  private paintBase(L: Kinelight, v: ReturnType<Deck['stripView']>) {
    const { tr, dur, span, start } = v, W = STRIP_W, H = STRIP_H - LABEL_H;
    const c = this.canvas(W, H, 'base'), g = c.getContext('2d')!;
    g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (!tr) { g.fillStyle = '#888'; g.font = 'bold 20px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Load a piece to see it here', W / 2, H / 2); return c; }
          const xOf = (s: number) => ((s - start) / span) * W, mid = H / 2;
          const peaks = tr.peaks || [];
          // The saved detailed waveform (the same as every timeline), or the overview until it's made.
          const hw = waveNow((tr.audio || tr.video)?.mediaId);
          if (hw) {
            const pps = W / span, total = Math.min(32000, Math.ceil((tr.duration || dur) * pps)), key = `${(tr.audio || tr.video)?.mediaId}|${pps.toFixed(3)}|${H}`;
            if (this.waveCache?.key !== key) {
              const wc = document.createElement('canvas'); wc.width = Math.max(1, total); wc.height = H;
              drawWave(wc.getContext('2d')!, hw, 0, total, 1, (x) => x / pps, mid, mid - 4, '#65a30d');
              this.waveCache = { key, c: wc, pxPerSec: pps };
            }
            g.drawImage(this.waveCache.c, -start * this.waveCache.pxPerSec, 0);
          }
          else { g.fillStyle = '#3f6212'; for (let x = 0; x < W; x++) { const a = start + (x / W) * span, i = Math.floor((a / (tr.duration || dur)) * peaks.length); const y = Math.max(1, (peaks[i] || 0) * (mid - 4)); g.fillRect(x, mid - y, 1, y * 2); } }
          g.textBaseline = 'alphabetic'; g.textAlign = 'left';
          for (const e of tr.events) {
            const x = xOf(e.time); if (x < -4 || x > W + 4) continue;
            const colr: RGB = e.kind === 'pyro' ? [0.98, 0.45, 0.09] : e.kind === 'blackout' ? [0.97, 0.44, 0.44] : e.kind === 'look' ? [0.22, 0.74, 0.97] : e.kind === 'follow' ? [0.13, 0.83, 0.93] : e.kind === 'videoMap' ? [0.75, 0.52, 0.99] : e.kind === 'videoWall' ? [0.18, 0.83, 0.75] : e.kind === 'fxStop' ? [0.65, 0.55, 0.98] : [0.64, 0.9, 0.21];
            g.fillStyle = `rgb(${colr.map((v) => Math.round(v * 255)).join(',')})`; g.fillRect(x, 0, 3, H);
            if (e.duration) { g.globalAlpha = 0.25; g.fillRect(x, 0, (e.duration / span) * W, H); g.globalAlpha = 1; }
            const cue = e.kind === 'cue' ? L.cues.list.find((q) => q.id === e.ref) : null;
            const txt = cue ? `Q${cue.number}` : e.kind === 'look' ? (L.show.looks.find((l) => l.id === e.ref)?.name || 'Look') : e.kind === 'blackout' ? 'BO' : e.kind === 'pyro' ? 'FX' : '';
            if (txt) { g.font = 'bold 14px system-ui'; g.fillText(txt, x + 5, 16); }
          }
    return c;
  }
  /** The strip's picture with the playhead (and what's played tinted) over it, for the part from x0, w wide. */
  private paintOver(g: CanvasRenderingContext2D, base: HTMLCanvasElement, v: ReturnType<Deck['stripView']>, x0: number, w: number, withTime: boolean) {
    const H = STRIP_H - LABEL_H, px = ((v.t - v.start) / v.span) * STRIP_W;
    g.globalAlpha = 1; g.drawImage(base, x0, 0, w, H, 0, 0, w, H);
    if (!v.tr) return;
    g.fillStyle = '#a3e63540'; g.fillRect(0, 0, Math.max(0, Math.min(w, px - x0)), H);
    g.fillStyle = '#fff'; g.fillRect(px - 1 - x0, 0, 3, H);
    if (withTime) { g.fillStyle = '#ffffffcc'; g.font = 'bold 14px ui-monospace, monospace'; g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillText(smpte(v.t, v.tr.fps).slice(3, 11), STRIP_W - 6 - x0, H - 6); }
  }
  private paintLabels(L: Kinelight, g: CanvasRenderingContext2D) {
    const H = STRIP_H - LABEL_H, dials = Array.from({ length: DIALS }, (_, i) => this.dialText(L, i));
    g.globalAlpha = 1; g.fillStyle = '#111'; g.fillRect(0, H, STRIP_W, LABEL_H);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 13px system-ui, -apple-system, sans-serif';
    dials.forEach((txt, i) => {
      if (i) { g.fillStyle = '#333'; g.fillRect(i * ZONE_W, H, 1, LABEL_H); }
      g.fillStyle = this.dialDown[i] ? '#fff' : '#a3e635';
      g.fillText(txt.length > 26 ? txt.slice(0, 25) + '…' : txt, i * ZONE_W + ZONE_W / 2, H + LABEL_H / 2 + 1);
    });
  }
  private sentBase = '';
  private sentPx = -1;
  private sentTimeAt = 0;
  private lastPartAt = 0;
  private keysAt = 0;
  private sends: number[] = [];
  /** How many times a second the touch strip is being updated (for the settings). */
  get stripRate() { const now = performance.now(); this.sends = this.sends.filter((x) => now - x < 1000); return this.sends.length; }
  private async drawStrip(L: Kinelight) {
    const v = this.stripView(), H = STRIP_H - LABEL_H;
    const dials = Array.from({ length: DIALS }, (_, i) => this.dialText(L, i));
    const labelSig = dials.join('|') + '|' + this.dialDown.join(',');
    const hasWave = v.tr ? !!waveNow((v.tr.audio || v.tr.video)?.mediaId) : false;
    const baseSig = v.tr ? `${hasWave ? 'w' : ''}${v.tr.id}|${v.span.toFixed(3)}|${v.start.toFixed(3)}|${v.tr.events.map((e) => e.id + ':' + e.time + ':' + (e.duration || 0)).join(',')}|${L.cues.list.length}` : 'none';
    const px = Math.round(((v.t - v.start) / v.span) * STRIP_W);
    const now = performance.now();
    if (v.following && v.tr && labelSig === this.sentLabels) {
      // Following: the picture slides a pixel at a time under the playhead in the middle — the track part is sent
      // whole, up to 20 times a second (the dials' row only when it changes).
      const shift = Math.round(v.start * (STRIP_W / v.span)), sig = `${baseSig.replace(/\|[-0-9.]+\|/, '|')}|${shift}`;
      if (sig === this.sentBase || now - this.lastPartAt < 50) return;
      const base = this.paintBase(L, v), c = this.canvas(STRIP_W, H, 'slide'), g = c.getContext('2d')!;
      this.paintOver(g, base, v, 0, STRIP_W, true);
      this.lastPartAt = now;
      await this.stripImage(0, 0, STRIP_W, H, await this.jpeg(c, 0.7));
      this.sentBase = sig; this.sentPx = px; this.sentTimeAt = now; this.sends.push(now);
      return;
    }
    if (baseSig !== this.sentBase || labelSig !== this.sentLabels) {
      // Everything: a new page, new events, a zoom, new dial labels.
      const base = this.paintBase(L, v), c = this.canvas(STRIP_W, STRIP_H, 'strip'), g = c.getContext('2d')!;
      this.paintOver(g, base, v, 0, STRIP_W, true); this.paintLabels(L, g);
      await this.stripImage(0, 0, STRIP_W, STRIP_H, await this.jpeg(c, 0.8));
      this.sentBase = baseSig; this.sentLabels = labelSig; this.sentPx = px; this.sentTimeAt = now; this.sends.push(now);
      return;
    }
    const base = this.canvas(STRIP_W, H, 'base');
    if (px !== this.sentPx && now - this.lastPartAt >= 50) {
      // Just the playhead: the part between where it was and where it is — at least 48 px wide and lined up on 16 px
      // (the deck scrambles very thin slices, and they can spill onto the keys), no more than 20 times a second.
      const a = Math.max(0, Math.floor((Math.min(this.sentPx, px) - 6) / 16) * 16), b = Math.min(STRIP_W, Math.ceil((Math.max(this.sentPx, px) + 7) / 16) * 16);
      const w = Math.min(STRIP_W, Math.max(48, b - a)), x0 = Math.max(0, Math.min(a, STRIP_W - w)), part = this.canvas(w, H, 'ph'), g = part.getContext('2d')!;
      this.lastPartAt = now;
      this.paintOver(g, base, v, x0, w, false);
      await this.stripImage(x0, 0, w, H, await this.jpeg(part, 0.85));
      this.sentPx = px; this.sends.push(now);
    }
    if (v.tr && now - this.sentTimeAt > 250) {
      // The time in the corner, four times a second.
      const w = 112, x0 = STRIP_W - w, part = this.canvas(w, H, 'tc'), g = part.getContext('2d')!;
      this.paintOver(g, base, v, x0, w, true);
      await this.stripImage(x0, 0, w, H, await this.jpeg(part, 0.85));
      this.sentTimeAt = now;
    }
  }
  private async draw() {
    if (this.busy || !this.connected || !this.getL) return;
    this.busy = true;
    try {
      const L = this.getL();
      // Every few seconds the keys are drawn again, so a key that ever shows a scrambled picture puts itself right.
      if (performance.now() - this.keysAt > 4000) { this.sentKeys.clear(); this.keysAt = performance.now(); }
      for (let i = 0; i < KEYS; i++) {
        const f = this.keyFace(L, i);
        if (this.sentKeys.get(i) === f.sig) continue;
        const c = this.canvas(KEY_PX, KEY_PX); f.paint(c.getContext('2d')!);
        await this.keyImage(i, await this.jpeg(c, 0.85)); this.sentKeys.set(i, f.sig);
      }
      await this.drawStrip(L);
    } finally { this.busy = false; }
  }
  /** Draw everything again (after a change of layout). */
  redraw() { this.sentKeys.clear(); this.sentBase = ''; this.sentLabels = ''; this.sentPx = -1; }

  // ---------- input ----------
  private onInput = (e: { reportId: number; data: DataView }) => {
    if (e.reportId !== 0x01) return;
    const d = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    const L = this.getL?.(); if (!L) return;
    if (d[0] === 0x00) {
      for (let i = 0; i < KEYS; i++) {
        const down = !!d[3 + i]; if (down === this.keyDown[i]) continue;
        this.keyDown[i] = down; this.last = `Key ${i + 1} ${down ? 'down' : 'up'}`;
        const x = this.layout.keys[i]; if (x) perform(L, x, down ? 1 : 0, down ? 'press' : 'release');
      }
    } else if (d[0] === 0x03 && d[3] === 0x00) {
      for (let i = 0; i < DIALS; i++) {
        const down = !!d[4 + i]; if (down === this.dialDown[i]) continue;
        this.dialDown[i] = down; this.last = `Dial ${i + 1} ${down ? 'pressed' : 'let go'}`;
        this.press(L, i, down);
      }
    } else if (d[0] === 0x03 && d[3] === 0x01) {
      for (let i = 0; i < DIALS; i++) {
        const n = (d[4 + i] << 24) >> 24; if (!n) continue;
        this.last = `Dial ${i + 1} turned ${n > 0 ? 'right' : 'left'}`;
        this.turn(L, i, n);
      }
    } else if (d[0] === 0x02) {
      if (this.layout.touch === false) return;
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength), x = v.getUint16(5, true);
      if (d[3] === 1) { this.last = 'Strip tapped'; this.tap(x); }
      else if (d[3] === 2) { this.last = 'Strip held'; this.view = { ...this.view, start: null }; }
      else if (d[3] === 3) { const x2 = v.getUint16(9, true); this.last = 'Strip swiped'; this.swipe(x2 - x); }
    }
    this.emit();
  };
  /** Where the strip's view starts now. */
  private viewStart() {
    const dur = Math.max(1, player.duration || player.track?.duration || 1), span = Math.min(dur, this.view.span);
    return { dur, span, start: Math.max(0, Math.min(dur - span, this.view.start ?? this.pageStart ?? player.time - span * 0.15)) };
  }
  /** Tap the strip: jump the track to that point. */
  private tap(x: number) {
    if (!player.track) return;
    const { span, start } = this.viewStart();
    player.seek(start + (Math.max(0, Math.min(STRIP_W, x)) / STRIP_W) * span);
  }
  /** Swipe the strip: move along the track (drag the picture with your finger). */
  private swipe(dx: number) {
    if (!player.track) return;
    const { dur, span, start } = this.viewStart();
    this.view = { ...this.view, start: Math.max(0, Math.min(dur - span, start - (dx / STRIP_W) * span)) };
  }
  private press(L: Kinelight, i: number, down: boolean) {
    const x = this.layout.knobs[i]?.press;
    if (x) { perform(L, x, down ? 1 : 0, down ? 'press' : 'release'); return; }
    if (!down) return;
    if (i === 0) this.view = { span: 30, start: null };
    else if (i === 1 && player.track) void (player.playing ? player.pause() : player.play());
  }
  private turn(L: Kinelight, i: number, clicks: number) {
    const k = this.layout.knobs[i]?.turn; if (!k) return;
    if (k.t === 'stripZoom') { this.view = { ...this.view, span: Math.max(2, Math.min(600, this.view.span * Math.pow(0.88, clicks))) }; return; }
    if (k.t === 'scrub') { if (player.media) { const step = Math.max(0.04, this.view.span / 80); player.seek(Math.max(0, player.time + clicks * step)); this.view = { ...this.view, start: null }; } return; }
    const v = faderValue(L, k.target); if (v == null) return;
    perform(L, k.target, Math.max(0, Math.min(1, v + clicks * 0.02)), null);
  }
}

/** Where a fader-type action is now (0..1), so a dial can turn it up or down from there. */
export function faderValue(L: Kinelight, x: MidiTarget): number | null {
  switch (x.t) {
    case 'grandMaster': return L.show.grandMaster;
    case 'groupMaster': return L.show.groups.find((g) => g.id === x.id)?.master ?? null;
    case 'groupSlot': return L.show.groups[x.id - 1]?.master ?? null;
    case 'soundLevel': return outputs.sound.volume;
    case 'screenBrightness': return outputs.screen.brightness;
    case 'houseZone': return houseOf(L.show).zones.find((z) => z.id === x.id)?.level ?? null;
    case 'houseAll': { const zs = houseOf(L.show).zones; return zs.length ? Math.max(...zs.map((z) => z.level)) : null; }
    case 'tempo': return (L.tempo.bpm - 60) / 120;
    case 'presetFade': return L.presetFade / 10;
    case 'trackAmount': return L.show.tracking?.lightAmount ?? 1;
    case 'trackGlide': return L.show.tracking?.lightSmooth ?? 0.3;
    case 'fxSize': { const e = x.id ? L.effects.find((f) => f.id === x.id) : L.effects[0]; return e ? e.size : null; }
    case 'fxSpeed': { const e = x.id ? L.effects.find((f) => f.id === x.id) : L.effects[0]; return e ? Math.log(Math.max(0.05, e.speed) / 0.05) / Math.log(80) : null; }
    case 'sfxLevel': { const f = L.show.fixtures.find((d) => d.id === x.id); return f ? (L.prog.levels[f.id]?.[sfxConfig(f).fireChannel] ?? 0) / 255 : null; }
    default: return null;
  }
}
export const deck = new Deck();
