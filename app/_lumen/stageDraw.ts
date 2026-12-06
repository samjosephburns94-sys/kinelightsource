import { drawWave, type Wave } from './waveform';
// The tracker drawing shared by the GO panel (Shows › Show mode) and, in the same form, the iPad's Show view.
// The playhead is always in the middle. Around it: the playing track's waveform with every cue (line + fade ramp)
// and its blackouts / effects / pyro shapes, and laid over it the things that will go by themselves — a house
// change as a box with its fade ramping up or down, a wait, an audio step, even the next piece's waveform — each
// at the moment it starts, so the delays and fades can be seen coming.

export type StageEvent = { kind: string; t: number; label?: string; delay?: number; fade?: number; dur?: number; fi?: number; fo?: number; on?: boolean };
/** Something on the tracker away from the track: `dt` = seconds from now that it starts. */
export type StageItem = { dt: number; len: number; delay?: number; kind: string; label: string; color: string; up?: boolean; wave?: number[] | null; running?: boolean };
export type StageDraw = {
  /** The playing track's time and length (null: nothing playing). */
  t: number | null; dur: number; wave: number[] | null; events: StageEvent[]; dim: boolean;
  /** The saved detailed waveform of the playing track (drawn instead of `wave` when there is one). */
  hi?: Wave | null;
  trimStart?: number; trimEnd?: number;
  items: StageItem[];
  /** Seconds shown across the width (the playhead stays in the middle). */
  win: number;
};
export function stageWindow(win: number) { return { half: win / 2 }; }
const shrink = (pk: number[], n: number) => Array.from({ length: n }, (_, i) => { const a = Math.floor((i / n) * pk.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * pk.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, pk[k] || 0); return m; });
export function drawStage(c: HTMLCanvasElement, o: StageDraw) {
  const dpr = window.devicePixelRatio || 1, w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
  if (!w || !h) return;
  if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
  const g = c.getContext('2d')!; g.clearRect(0, 0, w, h);
  const half = o.win / 2, X = (rel: number) => ((rel + half) / o.win) * w;
  const top = h * 0.26, bot = h * 0.74, mid = (top + bot) / 2, amp = (bot - top) / 2;
  const font = (px: number) => { g.font = `800 ${px * dpr}px ui-monospace, Menlo, monospace`; };
  // --- the time frame behind everything: a line every few seconds with its time (the track's time while one is
  // playing, otherwise seconds from now), and a stronger line each bigger step.
  {
    const step = o.win <= 40 ? 5 : 10, major = step * (o.win <= 40 ? 2 : 3), base = o.t != null && o.dur > 0 ? o.t : 0;
    font(10);
    for (let k = Math.floor((base - half) / step) * step; k <= base + half; k += step) {
      const x = X(k - base); if (x < -2 || x > w + 2) continue;
      const big = Math.abs(k % major) < 1e-6;
      g.fillStyle = big ? '#ffffff22' : '#ffffff10'; g.fillRect(Math.round(x), top - 6 * dpr, Math.max(1, dpr), bot - top + 12 * dpr);
      if (!big && o.win > 40) continue;
      const lab = o.t != null && o.dur > 0 ? (k < 0 ? '' : `${Math.floor(k / 60)}:${String(Math.floor(k % 60)).padStart(2, '0')}`) : k === 0 ? 'now' : `${k > 0 ? '+' : '−'}${Math.abs(k)} s`;
      if (lab) { g.fillStyle = big ? '#ffffff66' : '#ffffff40'; g.fillText(lab, x + 3 * dpr, top - 9 * dpr); }
    }
  }
  // --- the playing track (relative time: media time minus where it is now)
  if (o.t != null && o.dur > 0) {
    const t = o.t, R = (m: number) => m - t, fade = o.dim ? 0.35 : 1;
    const wv = o.wave || [];
    if (o.hi) drawWave(g, o.hi, 0, w, Math.max(1, Math.round(dpr)), (x) => t + (x / w) * o.win - half, mid, amp, '#8fd14f', (m) => (m < 0 || m > o.dur ? 0 : (m < t ? 0.4 : 0.95) * fade));
    else if (wv.length) for (let x = 0; x < w; x += 2 * dpr) {
      const m = t + (x / w) * o.win - half; if (m < 0 || m > o.dur) continue;
      const v = (wv[Math.min(wv.length - 1, Math.floor((m / o.dur) * wv.length))] || 0) / 99;
      g.globalAlpha = (m < t ? 0.4 : 0.95) * fade; g.fillStyle = '#8fd14f';
      g.fillRect(x, mid - v * amp, 1.6 * dpr, Math.max(1, v * amp * 2));
    }
    g.globalAlpha = 1;
    g.fillStyle = '#000000aa';
    if (o.trimStart) g.fillRect(X(R(0)), 0, X(R(o.trimStart)) - X(R(0)), h);
    if (o.trimEnd && o.trimEnd < o.dur) g.fillRect(X(R(o.trimEnd)), 0, X(R(o.dur)) - X(R(o.trimEnd)), h);
    const COL: Record<string, string> = { blackout: '#f87171', fxStop: '#a78bfa', pyro: '#f97316', follow: '#22d3ee', videoMap: '#c084fc', videoWall: '#2dd4bf' };
    for (const e of o.events) {
      if (e.kind === 'cue' || !COL[e.kind]) continue;
      const len = e.dur || 0, fi = e.fi || 0, fo = e.fo || 0, end = len ? len + fo : fi;
      if (X(R(e.t + end)) < -5 || X(R(e.t)) > w + 5) continue;
      g.globalAlpha = fade; g.strokeStyle = COL[e.kind]; g.fillStyle = COL[e.kind] + '40'; g.lineWidth = 2 * dpr;
      if (!end) { g.fillStyle = COL[e.kind]; g.fillRect(X(R(e.t)) - dpr, bot - 14 * dpr, 2 * dpr, 14 * dpr); const L = e.kind === 'blackout' ? (e.on === false ? 'UP' : 'B') : e.kind === 'fxStop' ? 'E' : e.kind === 'pyro' ? 'P' : e.kind === 'videoMap' ? 'V' : e.kind === 'videoWall' ? 'W' : e.kind === 'follow' ? 'T' : 'L'; font(11); const lw = g.measureText(L).width; g.fillRect(X(R(e.t)) + 3 * dpr, bot - 32 * dpr, lw + 8 * dpr, 15 * dpr); g.fillStyle = '#111'; g.fillText(L, X(R(e.t)) + 7 * dpr, bot - 20.5 * dpr); continue; }
      const yT = bot - (bot - top) * 0.35;
      g.beginPath(); g.moveTo(X(R(e.t)), bot); g.lineTo(X(R(e.t + fi)), yT);
      if (len) { g.lineTo(X(R(e.t + len)), yT); g.lineTo(X(R(e.t + len + fo)), bot); } else g.lineTo(X(R(e.t + end)), yT);
      g.closePath(); g.fill(); g.stroke();
    // A letter on each: B blackout, E effects, P pyro, L look.
    if (!(X(R(e.t + end)) < -5 || X(R(e.t)) > w + 5)) {
      const L = e.kind === 'blackout' ? (e.on === false ? 'UP' : 'B') : e.kind === 'fxStop' ? 'E' : e.kind === 'pyro' ? 'P' : e.kind === 'videoMap' ? 'V' : e.kind === 'videoWall' ? 'W' : e.kind === 'follow' ? 'T' : 'L';
      const bx = X(R(e.t)) + 3 * dpr, by2 = bot - (bot - top) * 0.35 - 18 * dpr;
      font(11); const lw = g.measureText(L).width;
      g.globalAlpha = fade; g.fillStyle = COL[e.kind]; g.fillRect(bx, by2, lw + 8 * dpr, 15 * dpr); g.fillStyle = '#111'; g.fillText(L, bx + 4 * dpr, by2 + 11.5 * dpr); g.globalAlpha = 1;
    }
    }
    font(12);
    for (const e of o.events) {
      if (e.kind !== 'cue') continue;
      const x = X(R(e.t)); if (x < -200 || x > w + 5) continue;
      g.globalAlpha = fade * (e.t <= t ? 0.5 : 1);
      const d = e.delay || 0, f = e.fade || 0;
      if (f > 0) {
        g.fillStyle = '#ffffff22'; g.strokeStyle = '#ffffffcc'; g.lineWidth = 1.6 * dpr;
        g.beginPath(); g.moveTo(X(R(e.t + d)), bot); g.lineTo(X(R(e.t + d + f)), top); g.lineTo(X(R(e.t + d + f)), bot); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(x, bot); g.lineTo(X(R(e.t + d)), bot); g.lineTo(X(R(e.t + d + f)), top); g.stroke();
      }
      g.fillStyle = '#fff'; g.fillRect(x - dpr, top - 6 * dpr, 2 * dpr, bot - top + 12 * dpr);
      g.fillText(e.label || 'Q', x + 4 * dpr, top + 12 * dpr);
    }
    g.globalAlpha = 1;
  }
  // --- what's coming (and what's running) laid over the track
  const next = o.items.find((it) => !it.running && it.dt > 0);
  if (next && next.dt > 0) {
    // The delay up to the next automatic GO.
    g.fillStyle = '#ef444426'; g.fillRect(X(0), top, X(next.dt) - X(0), bot - top);
    font(11); g.fillStyle = '#ff8a8a'; g.fillText(`${next.dt.toFixed(1)} s`, X(0) + 6 * dpr, bot - 6 * dpr);
  }
  o.items.forEach((it0, idx) => {
    // Its own delay first (a cue's delay after its GO): a red band, then the item itself where it really starts.
    const dd = it0.delay || 0;
    if (dd > 0) { const a = X(it0.dt), b = X(it0.dt + dd); if (b > -10 && a < w + 10) { g.fillStyle = '#ef444430'; g.fillRect(a, top, b - a, bot - top); g.strokeStyle = '#ef4444'; g.lineWidth = 2 * dpr; g.setLineDash([4 * dpr, 3 * dpr]); g.beginPath(); g.moveTo(a, mid); g.lineTo(b, mid); g.stroke(); g.setLineDash([]); } }
    const it = dd > 0 ? { ...it0, dt: it0.dt + dd } : it0;
    const x0 = X(it.dt), x1 = Math.max(x0 + 8 * dpr, X(it.dt + Math.max(0, it.len)));
    if (x1 < -10 || x0 > w + 10) return;
    const over = it.dt + it.len < 0 ? Math.min(1, -(it.dt + it.len) / 1.5) : 0; // finished: stays, faded back
    g.globalAlpha = 1 - over * 0.7;
    if (it.kind === 'piece') {
      // The next piece's waveform, as it will play.
      const pk = it.wave?.length ? shrink(it.wave, 300) : [];
      g.fillStyle = '#c7f59a';
      for (let x = Math.max(0, x0); x < Math.min(w, x1); x += 2 * dpr) { const v = pk.length ? pk[Math.floor(((x - x0) / (x1 - x0)) * pk.length)] || 0 : 0.15; g.fillRect(x, mid - v * amp * 0.9, 1.6 * dpr, Math.max(1, v * amp * 1.8)); }
      g.strokeStyle = '#c7f59a'; g.lineWidth = 2 * dpr; g.strokeRect(x0, top - 4 * dpr, Math.min(w, x1) - x0, bot - top + 8 * dpr);
    } else {
      // A step: a box over its length; a house change ramps up or down across its fade.
      const by = top + (bot - top) * 0.08, bh = (bot - top) * 0.5;
      g.fillStyle = it.color + '33'; g.fillRect(x0, by, x1 - x0, bh);
      g.strokeStyle = it.color; g.lineWidth = 2 * dpr; g.strokeRect(x0, by, x1 - x0, bh);
      // An audio / video file: its waveform inside the box, in the step's colour.
      if (it.wave && it.wave.length && (it.kind === 'audio' || it.kind === 'video')) {
        const pk = shrink(it.wave, 300), cy = by + bh / 2;
        g.fillStyle = it.color;
        for (let x = Math.max(0, x0); x < Math.min(w, x1); x += 2 * dpr) { const v = pk[Math.floor(((x - x0) / (x1 - x0)) * pk.length)] || 0; g.fillRect(x, cy - v * bh * 0.45, 1.6 * dpr, Math.max(1, v * bh * 0.9)); }
      }
      if (it.kind === 'house' && it.len > 0) { g.strokeStyle = '#fbbf24'; g.lineWidth = 3 * dpr; g.beginPath(); if (it.up) { g.moveTo(x0, by + bh); g.lineTo(x1, by); } else { g.moveTo(x0, by); g.lineTo(x1, by + bh); } g.stroke(); }
      // Running (or under way, like a timer counting down): it fills as it goes.
      if ((it.running || (it.dt < 0 && it.dt + it.len > 0)) && it.len > 0) { const p = Math.max(0, Math.min(1, -it.dt / it.len)); g.fillStyle = it.color + '55'; g.fillRect(x0, by, (x1 - x0) * p, bh); }
    }
    g.fillStyle = it.kind === 'piece' ? '#c7f59a' : it.color; g.fillRect(x0 - dpr, 0, 2 * dpr, h);
    // A timer under way counts down in its label.
    const lab = it.kind === 'timer' && it.dt < 0 && it.dt + it.len > 0 ? `${it.label} · ${Math.floor((it.dt + it.len) / 60)}:${String(Math.floor((it.dt + it.len) % 60)).padStart(2, '0')} left` : it.label;
    font(12); const tw = g.measureText(lab).width, lx = Math.max(4 * dpr, Math.min(w - tw - 12 * dpr, x0 + 6 * dpr));
    const ly = bot + 6 * dpr + (idx % 2) * 19 * dpr;
    g.fillStyle = '#000000cc'; g.fillRect(lx - 4 * dpr, ly, tw + 8 * dpr, 17 * dpr);
    g.fillStyle = it.kind === 'piece' ? '#c7f59a' : it.color; g.fillText(lab, lx, ly + 13 * dpr);
    g.globalAlpha = 1;
  });
  // --- the playhead, always in the middle
  g.fillStyle = '#fbbf24'; g.shadowColor = '#fbbf24'; g.shadowBlur = 10 * dpr; g.fillRect(X(0) - 1.5 * dpr, 0, 3 * dpr, h); g.shadowBlur = 0;
}
