/*
 * Kinelight beat analysis, in a worker so the lights never wait for it (a half-hour track takes a few seconds).
 *
 * In:  { id, pcm: Float32Array (mono), sampleRate }
 * Out: { id, beats: number[] | null, quiet: [from, to][], grid: [from, to][] }  — every beat in seconds from the start of the file (null
 *      when no beat can be found: speech, silence, a drone), and the stretches with no music in them (a voice on its
 *      own, speech, silence), in seconds; `grid` = the stretches whose beats were put on a dead-even grid.
 *
 * How: (1) onset strength — how much new sound starts at each moment, in bands across the whole spectrum (spectral
 * flux), about every 12 ms; (2) the tempo around each second of the track, from how the onsets repeat
 * (autocorrelation), joined into the steadiest path so it can't flip between half and double time; (3) the beats
 * themselves by dynamic programming (Ellis, "Beat Tracking by Dynamic Programming", 2007): the run of beats that lands
 * on the strongest onsets while keeping to the tempo there. app/_lumen/beats.ts turns the beats into tempo sections.
 */
const FRAME = 512, HOP = 128, TARGET_RATE = 11025;
// Tempos looked for, and the tempo it leans towards when the music fits two (a song at 64 also fits 128): around
// 108, as a person tapping along would. Half / double is one click to change afterwards.
const MIN_BPM = 60, MAX_BPM = 200, PRIOR_BPM = 108, PRIOR_OCTAVES = 0.6, TIGHTNESS = 600;
/** In-place radix-2 FFT (re, im of length 2^k). */
function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1)
            j ^= bit;
        j ^= bit;
        if (i < j) {
            const a = re[i];
            re[i] = re[j];
            re[j] = a;
            const b = im[i];
            im[i] = im[j];
            im[j] = b;
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let cr = 1, ci = 0;
            for (let k = 0; k < len / 2; k++) {
                const a = i + k, b = a + len / 2;
                const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
                re[b] = re[a] - xr;
                im[b] = im[a] - xi;
                re[a] += xr;
                im[a] += xi;
                const t = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = t;
            }
        }
    }
}
const median = (a) => { if (!a.length)
    return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Onset strength per frame, and how many frames there are a second. */
function onsetStrength(pcm, sampleRate) {
    const dec = Math.max(1, Math.round(sampleRate / TARGET_RATE)), rate = sampleRate / dec;
    const n = Math.floor(pcm.length / dec), y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        let s = 0;
        for (let k = 0; k < dec; k++)
            s += pcm[i * dec + k];
        y[i] = s / dec;
    }
    const frames = Math.max(0, Math.floor((n - FRAME) / HOP) + 1), bins = FRAME / 2;
    const win = new Float32Array(FRAME);
    for (let i = 0; i < FRAME; i++)
        win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
    const re = new Float32Array(FRAME), im = new Float32Array(FRAME);
    // The spectrum in bands that each cover the same musical width (a third of an octave or so), so a kick drum or a
    // bass note counts for as much as a cymbal that fills hundreds of high bins.
    const BANDS = 36, fLo = 35, fHi = rate / 2, edge = (b) => Math.max(1, Math.min(bins, Math.round(((fLo * Math.pow(fHi / fLo, b / BANDS)) / rate) * FRAME)));
    const bandOf = new Int16Array(bins).fill(-1);
    for (let b = 0; b < BANDS; b++)
        for (let k = edge(b); k < Math.max(edge(b) + 1, edge(b + 1)) && k < bins; k++)
            bandOf[k] = b;
    const band = new Float32Array(BANDS);
    // The bands two frames back (about 23 ms): a rise since then is something starting.
    let p1 = new Float32Array(BANDS), p2 = new Float32Array(BANDS), cur = new Float32Array(BANDS);
    const flux = new Float32Array(frames), fluxLow = new Float32Array(frames);
    // (Bass and kick drum — below about 220 Hz — also kept on their own: they say where the beat is, not the off-beat.)
    const isBass = new Uint8Array(BANDS); for (let b = 0; b < BANDS; b++) isBass[b] = fLo * Math.pow(fHi / fLo, (b + 0.5) / BANDS) < 220 ? 1 : 0;
    // How loud each frame is, and how much of that is bass (below 150 Hz): a voice on its own has next to none.
    const lowE = new Float32Array(frames), totE = new Float32Array(frames);
    const isLow = new Uint8Array(BANDS); for (let b = 0; b < BANDS; b++) isLow[b] = fLo * Math.pow(fHi / fLo, (b + 0.5) / BANDS) < 150 ? 1 : 0;
    for (let t = 0; t < frames; t++) {
        const o = t * HOP;
        for (let i = 0; i < FRAME; i++) {
            re[i] = y[o + i] * win[i];
            im[i] = 0;
        }
        fft(re, im);
        band.fill(0);
        for (let k = 1; k < bins; k++) {
            const b = bandOf[k];
            if (b >= 0)
                band[b] += Math.hypot(re[k], im[k]);
        }
        let lowSum = 0, totSum = 0; for (let b = 0; b < BANDS; b++) { totSum += band[b]; if (isLow[b]) lowSum += band[b]; }
        lowE[t] = lowSum; totE[t] = totSum;
        let f = 0, fl = 0;
        for (let b = 0; b < BANDS; b++) {
            const m = Math.log1p(2 * band[b]);
            cur[b] = m;
            const d = m - p2[b];
            if (d > 0) { f += d; if (isBass[b]) fl += d; }
        }
        flux[t] = t >= 2 ? f : 0; fluxLow[t] = t >= 2 ? fl : 0;
        const sw = p2;
        p2 = p1;
        p1 = cur;
        cur = sw;
    }
    // Take away the running average (so a loud, busy passage doesn't read as one long onset), keep what's above it.
    const fps = rate / HOP, half = Math.round(fps * 0.4);
    const level = (fx) => {
        const out = new Float32Array(frames);
        let sum = 0, a = 0, b = 0;
        for (let t = 0; t < frames; t++) {
            while (b < frames && b <= t + half) sum += fx[b++];
            while (a < t - half) sum -= fx[a++];
            out[t] = Math.max(0, fx[t] - sum / (b - a));
        }
        let sq = 0; for (let t = 0; t < frames; t++) sq += out[t] * out[t];
        const sd = Math.sqrt(sq / Math.max(1, frames)) || 1;
        for (let t = 0; t < frames; t++) out[t] /= sd;
        return out;
    };
    const env = level(flux), envLow = level(fluxLow);
    return { env, envLow, fps, rate, lowE, totE, y, bandOf, win };
}
/** The beat period (in frames) at every frame: tempo second by second, joined into the steadiest path. */
function tempoCurve(env, fps) {
    const n = env.length, lo = Math.max(2, Math.floor((60 / MAX_BPM) * fps)), hi = Math.ceil((60 / MIN_BPM) * fps), S = hi - lo + 1;
    const W = Math.round(8 * fps), step = Math.max(1, Math.round(fps));
    const centres = [];
    for (let c = 0; c < n; c += step)
        centres.push(c);
    const T = centres.length;
    const prior = new Float32Array(S);
    for (let s = 0; s < S; s++) {
        const o = Math.log2((60 * fps) / (lo + s) / PRIOR_BPM) / PRIOR_OCTAVES;
        prior[s] = Math.exp(-0.5 * o * o);
    }
    const score = Array.from({ length: T }, () => new Float32Array(S));
    const acf = new Float32Array(2 * hi + 2);
    for (let w = 0; w < T; w++) {
        const a = Math.max(0, Math.min(n - 1, centres[w] - (W >> 1))), b = Math.min(n, a + W);
        let energy = 0;
        for (let i = a; i < b; i++)
            energy += env[i] * env[i];
        if (b - a < hi * 2 + 2 || energy < 1e-6)
            continue; // silence, or too short: no opinion (the path carries through)
        for (let l = lo; l <= 2 * hi; l++) {
            let s = 0;
            const end = b - l;
            for (let i = a; i < end; i++)
                s += env[i] * env[i + l];
            acf[l] = end > a ? s / (end - a) : 0;
        }
        let best = 0;
        for (let s = 0; s < S; s++) {
            const l = lo + s;
            const v = (acf[l] + 0.5 * acf[2 * l]) * prior[s];
            score[w][s] = v;
            if (v > best)
                best = v;
        }
        if (best > 0)
            for (let s = 0; s < S; s++)
                score[w][s] /= best;
    }
    // The steadiest path through the seconds: a small tempo move costs next to nothing, a jump has to be earned by
    // several seconds agreeing with it.
    const cost = (s1, s2) => { const o = Math.log2((lo + s1) / (lo + s2)); return Math.min(2.5, 14 * o * o); };
    let prev = new Float32Array(score[0] || S);
    const back = [];
    for (let w = 1; w < T; w++) {
        const cur = new Float32Array(S), bk = new Int16Array(S);
        for (let s = 0; s < S; s++) {
            let m = -Infinity, arg = 0;
            for (let q = 0; q < S; q++) {
                const v = prev[q] - cost(q, s);
                if (v > m) {
                    m = v;
                    arg = q;
                }
            }
            cur[s] = m + score[w][s];
            bk[s] = arg;
        }
        back.push(bk);
        prev = cur;
    }
    const path = new Int16Array(T);
    let end = 0;
    for (let s = 1; s < S; s++)
        if (prev[s] > prev[end])
            end = s;
    path[T - 1] = end;
    for (let w = T - 1; w > 0; w--)
        path[w - 1] = back[w - 1][path[w]];
    // A finer period than whole frames, from the scores either side of the chosen one.
    const fine = new Float32Array(T);
    for (let w = 0; w < T; w++) {
        const s = path[w], y0 = score[w][s - 1], y1 = score[w][s], y2 = score[w][s + 1];
        let d = 0;
        if (s > 0 && s < S - 1 && y1 > 0) {
            const den = y0 - 2 * y1 + y2;
            if (den < 0)
                d = Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den));
        }
        fine[w] = lo + s + d;
    }
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const x = i / step, w0 = Math.min(T - 1, Math.floor(x)), w1 = Math.min(T - 1, w0 + 1), f = x - w0;
        out[i] = fine[w0] * (1 - f) + fine[w1] * f;
    }
    return out;
}
/** The beats (frame numbers): the run that lands on the strongest onsets while keeping to the tempo at each point. */
function trackBeats(env, period) {
    const n = env.length;
    if (n < 8)
        return [];
    // Onsets smeared a little either side of where a beat would sit (so a beat a touch early or late still counts).
    const local = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const P = period[i], R = Math.round(P);
        let s = 0;
        for (let k = -R; k <= R; k++) {
            const j = i + k;
            if (j < 0 || j >= n)
                continue;
            const x = (k * 32) / P;
            s += env[j] * Math.exp(-0.5 * x * x);
        }
        local[i] = s;
    }
    let top = 0;
    for (let i = 0; i < n; i++)
        if (local[i] > top)
            top = local[i];
    const cum = new Float32Array(n), back = new Int32Array(n).fill(-1);
    let first = true;
    for (let i = 0; i < n; i++) {
        const P = period[i], a = Math.max(0, Math.round(i - 2 * P)), b = Math.round(i - P / 2);
        let m = -Infinity, arg = -1;
        for (let j = a; j <= b; j++) {
            if (j < 0)
                continue;
            const lg = Math.log((i - j) / P);
            const v = cum[j] - TIGHTNESS * lg * lg;
            if (v > m) {
                m = v;
                arg = j;
            }
        }
        cum[i] = local[i] + (arg >= 0 ? m : 0);
        if (first && local[i] < 0.01 * top)
            back[i] = -1;
        else {
            back[i] = arg;
            first = false;
        }
    }
    // The last beat: the last peak of the running score that's as good as the others.
    const peaks = [];
    for (let i = 1; i < n - 1; i++)
        if (cum[i] > cum[i - 1] && cum[i] >= cum[i + 1])
            peaks.push(i);
    if (!peaks.length)
        return [];
    const med = median(peaks.map((i) => cum[i]));
    let tail = peaks[peaks.length - 1];
    for (let k = peaks.length - 1; k >= 0; k--)
        if (cum[peaks[k]] >= 0.5 * med) {
            tail = peaks[k];
            break;
        }
    const beats = [];
    for (let i = tail; i >= 0; i = back[i]) {
        beats.push(i);
        if (back[i] < 0)
            break;
    }
    beats.reverse();
    // Drop the beats counted through silence before the music starts and after it ends.
    const strength = beats.map((i) => local[i]), th = 0.25 * median(strength);
    let s0 = 0, s1 = beats.length - 1;
    while (s0 < s1 && strength[s0] < th)
        s0++;
    while (s1 > s0 && strength[s1] < th)
        s1--;
    return beats.slice(s0, s1 + 1);
}

/**
 * The stretches with no music in them: a voice on its own, speech, or silence. Second by second (looking 3 s either
 * side): there is next to no bass (under 5% of the sound is below 150 Hz) AND no clear pulse (the onsets don't repeat
 * at the beat), or it's silent. Without stems a voice can't be lifted off a quiet accompaniment — this goes by what
 * music has and a lone voice hasn't. Gaps of 2 s or less are filled in; stretches under 4 s are ignored.
 */
const NO_BASS = 0.05, NO_PULSE = 0.35, SILENT = 0.03;
function quietSpans(env, fps, period, lowE, totE) {
  const n = env.length, secs = Math.floor(n / fps); if (secs < 1) return [];
  const sorted = Float32Array.from(totE).sort(), loud = sorted[Math.floor(sorted.length * 0.95)] || 1;
  const quiet = new Uint8Array(secs), half = Math.round(3 * fps);
  for (let s = 0; s < secs; s++) {
    const c = Math.round(s * fps), a = Math.max(0, c - half), b = Math.min(n, c + half), l = Math.round(period[Math.min(n - 1, c)]);
    let pulse = 0;
    for (const L of [l - 1, l, l + 1, 2 * l]) { let xy = 0, xx = 0, yy = 0; for (let i = a; i < b - L; i++) { xy += env[i] * env[i + L]; xx += env[i] * env[i]; yy += env[i + L] * env[i + L]; } const r = xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0; if (r > pulse) pulse = r; }
    let lo = 0, to = 0; for (let i = a; i < b; i++) { lo += lowE[i]; to += totE[i]; }
    const bass = to > 0 ? lo / to : 0, level = to / Math.max(1, b - a) / loud;
    quiet[s] = (bass < NO_BASS && pulse < NO_PULSE) || level < SILENT ? 1 : 0;
  }
  const runs = (val) => { const out = []; let a = -1; for (let i = 0; i <= secs; i++) { const v = i < secs ? quiet[i] : -1; if (v === val && a < 0) a = i; if (v !== val && a >= 0) { out.push([a, i]); a = -1; } } return out; };
  for (const [a, b] of runs(0)) if (b - a <= 2 && a > 0 && b < secs) quiet.fill(1, a, b);
  for (const [a, b] of runs(1)) if (b - a < 4) quiet.fill(0, a, b);
  return runs(1);
}


// ---------------------------------------------------------------------------------------------------------------
// After the first pass: put each number on the right count, tighten every beat's timing, and even out the steady ones.
// (tempoSections below is the same code as in app/_lumen/beats.ts — keep the two in step.)
function tempoSections(beats, tolerance = 0.04, quiet = []) {
    if (beats.length < 3)
        return [];
    const gaps = beats.slice(1).map((t, i) => t - beats[i]);
    const local = gaps.map((_, k) => median(gaps.slice(Math.max(0, k - 2), k + 3)));
    const tol = Math.log(1 + tolerance), HOLD = 6, MIN = 8;
    let cuts = [0], ref = median(local.slice(0, 8)), run = 0;
    for (let k = 1; k < local.length; k++) {
        if (Math.abs(Math.log(local[k] / ref)) > tol)
            run++;
        else {
            run = 0;
            const from = cuts[cuts.length - 1];
            if ((k - from) % 4 === 0)
                ref = median(gaps.slice(from, k + 1));
        }
        if (run >= HOLD) {
            const at = k - HOLD + 1;
            cuts.push(at);
            ref = median(local.slice(at, at + 8));
            run = 0;
        }
    }
    const bpmOf = (a, b) => 60 / median(gaps.slice(a, b));
    // A stretch's tempo to show: its beats over the time they take (finer than any one gap).
    const meanBpm = (a, b) => (60 * (b - a)) / (beats[b] - beats[a]);
    // Short stretches (a pause, a couple of rushed bars) join whichever neighbour is closer in tempo.
    for (let again = true; again && cuts.length > 1;) {
        again = false;
        for (let s = 0; s < cuts.length; s++) {
            const a = cuts[s], b = s + 1 < cuts.length ? cuts[s + 1] : gaps.length;
            if (b - a >= MIN)
                continue;
            const me = bpmOf(a, b), left = s > 0 ? Math.abs(Math.log(bpmOf(cuts[s - 1], a) / me)) : Infinity, right = s + 1 < cuts.length ? Math.abs(Math.log(bpmOf(b, s + 2 < cuts.length ? cuts[s + 2] : gaps.length) / me)) : Infinity;
            if (left === Infinity && right === Infinity)
                break;
            if (left <= right)
                cuts.splice(s, 1);
            else
                cuts.splice(s + 1, 1);
            again = true;
            break;
        }
    }
    // Neighbours that ended up at the same tempo are one stretch.
    for (let s = cuts.length - 1; s > 0; s--) {
        const a = cuts[s - 1], m = cuts[s], b = s + 1 < cuts.length ? cuts[s + 1] : gaps.length;
        if (Math.abs(Math.log(bpmOf(a, m) / bpmOf(m, b))) <= tol / 2)
            cuts.splice(s, 1);
    }
    cuts = [...new Set(cuts)].sort((x, y) => x - y);
    // A stretch is steady when it lasts (16 beats or more) and its beats are evenly spaced. What's left between the
    // steady stretches — speech, a held note, free time between numbers — is joined up and marked as having no steady beat.
    const steady = (a, b) => { if (b - a < 16)
        return false; const g = gaps.slice(a, b), m = median(g); return median(g.map((x) => Math.abs(x - m))) / m < 0.035; };
    const parts = cuts.map((a, s) => { const b = s + 1 < cuts.length ? cuts[s + 1] : gaps.length; return { a, b, free: !steady(a, b) }; });
    const joined = [];
    for (const p of parts) {
        const last = joined[joined.length - 1];
        if (last && last.free && p.free)
            last.b = p.b;
        else
            joined.push({ ...p });
    }
    const byBeat = joined.map(({ a, b, free }, s) => ({ from: beats[a], to: s + 1 < joined.length ? beats[b] : beats[beats.length - 1] + gaps[gaps.length - 1], bpm: Math.round(meanBpm(a, b) * 10) / 10, beats: b - a, ...(free ? { free: true } : {}) }));
    if (!quiet.length)
        return byBeat;
    // Where there's no music (a voice on its own, speech, silence) there's no BPM: those stretches are cut out of the
    // sections they fall in. What's left of a section keeps its tempo if it still lasts 8 beats; otherwise it has none.
    const end = byBeat[byBeat.length - 1].to, start = byBeat[0].from;
    const cut = [];
    const count = (from, to) => { let n = 0; for (const t of beats)
        if (t >= from && t < to)
            n++; return n; };
    for (const sc of byBeat) {
        let at = sc.from;
        const push = (to, noMusic) => {
            if (to - at < 0.05)
                return;
            const n = count(at, to), keep = !noMusic && !sc.free && n >= 8;
            cut.push({ from: at, to, bpm: sc.bpm, beats: n, ...(keep ? {} : { free: true }), ...(noMusic ? { noMusic: true } : {}) });
            at = to;
        };
        for (const [qa, qb] of quiet) {
            const a = Math.max(qa, start), b = Math.min(qb, end);
            if (b <= at || a >= sc.to)
                continue;
            if (a > at)
                push(a, false);
            push(Math.min(b, sc.to), true);
        }
        push(sc.to, false);
    }
    // Join up what now sits side by side: no-BPM stretches of the same kind, and steady ones at the same tempo.
    const out = [];
    for (const sc of cut) {
        const last = out[out.length - 1];
        if (last && ((last.free && sc.free && !!last.noMusic === !!sc.noMusic) || (!last.free && !sc.free && last.bpm === sc.bpm))) {
            last.to = sc.to;
            last.beats += sc.beats;
        }
        else
            out.push({ ...sc });
    }
    return out;
}

const onAt = (e, f) => Math.max(e[f - 1] || 0, e[f] || 0, e[f + 1] || 0);
const meanOn = (e, list) => { let s = 0; for (const f of list) s += onAt(e, f); return list.length ? s / list.length : 0; };
/** How well a run of beats sits on the onsets: the average strength on the beats, and the strength of the typical one (so a count that only lands on something every third beat scores low even if those are loud). */
const beatFit = (e, list) => (list.length ? 0.5 * meanOn(e, list) + 0.5 * median(list.map((f) => onAt(e, f))) : 0);
/** How likely a tempo is to be the one you'd tap, before listening: centred on 110 BPM, falling away either side. */
const tapPrior = (bpm) => { const o = Math.log2(bpm / 110) / 0.55; return Math.exp(-0.5 * o * o); };
const TRIPLE = [4 / 3, 3 / 4, 3 / 2, 2 / 3];

/**
 * The counting level. A number with a swing, shuffle or 6/8 feel has three notes inside each beat, and the first pass
 * can lock onto a pulse that goes three-against-four with the real beat (the tempo reads 90 when it's 120, or the other
 * way round). For every steady section, the beats are found again at 4/3, 3/4, 3/2 and 2/3 of its tempo, and each
 * version is scored by how strong the onsets are on its beats, on average and on the typical beat (a wrong count
 * lands on the weak in-between notes two times out of three). A different count has to beat the first one by 12% to replace it. Then neighbours: two sections
 * side by side whose tempos are in one of those ratios are probably the same music counted two ways, so if either can
 * move to the other's count for a loss of under 10%, it does. (Half and double are left alone — one click in Media.)
 */
function fixLevels(env, period, frames, fps, timeOf, quiet) {
  const times = frames.map(timeOf);
  const secs = tempoSections(times, 0.04, quiet).filter((x) => !x.free && x.beats >= 16);
  const picks = [];
  for (const sc of secs) {
    const mine = frames.filter((f, i) => times[i] >= sc.from && times[i] < sc.to);
    if (mine.length < 16) continue;
    const fa = mine[0], fb = mine[mine.length - 1], pad = Math.round(2 * fps), a = Math.max(0, fa - pad), b = Math.min(env.length, fb + pad);
    const sub = env.subarray(a, b);
    const cands = [{ f: 1, frames: mine, bpm: sc.bpm, score: beatFit(env, mine) * tapPrior(sc.bpm) }];
    for (const f of TRIPLE) {
      const bpm = sc.bpm * f; if (bpm < 55 || bpm > 215) continue;
      const per = new Float32Array(b - a); for (let i = 0; i < per.length; i++) per[i] = period[a + i] / f;
      const got = trackBeats(sub, per).map((x) => x + a).filter((x) => x >= fa - 2 && x <= fb + 2);
      if (got.length < 12) continue;
      cands.push({ f, frames: got, bpm, score: beatFit(env, got) * tapPrior(bpm) });
    }
    let pick = 0; cands.forEach((c, i) => { if (i && c.score > cands[pick].score) pick = i; });
    picks.push({ sc, fa, fb, cands, pick: pick && cands[pick].score > 1.12 * cands[0].score ? pick : 0 });
  }
  for (let i = 1; i < picks.length; i++) {
    const p = picks[i - 1], q = picks[i]; if (q.sc.from - p.sc.to > 10) continue;
    const bp = p.cands[p.pick].bpm, bq = q.cands[q.pick].bpm;
    if (!TRIPLE.some((v) => Math.abs(bq / bp / v - 1) < 0.04)) continue;
    const alt = (x, target) => { let k = -1; x.cands.forEach((c, j) => { if (Math.abs(c.bpm / target - 1) < 0.04 && (k < 0 || c.score > x.cands[k].score)) k = j; }); return k; };
    const kq = alt(q, bp), kp = alt(p, bq);
    const keepQ = kq >= 0 ? q.cands[kq].score / q.cands[q.pick].score : 0, keepP = kp >= 0 ? p.cands[kp].score / p.cands[p.pick].score : 0;
    if (Math.max(keepQ, keepP) >= 0.9) { if (keepQ >= keepP) q.pick = kq; else p.pick = kp; }
  }
  let out = frames, changed = 0;
  for (const p of picks) { if (!p.pick) continue; changed++; out = out.filter((f) => f < p.fa - 2 || f > p.fb + 2).concat(p.cands[p.pick].frames); }
  out = out.slice().sort((x, y) => x - y).filter((f, i, arr) => !i || f - arr[i - 1] > 2);
  return { frames: out, changed };
}

/**
 * Each beat's exact moment. The first pass works in 12 ms steps; here the sound around every beat is looked at again
 * in 3 ms steps (29 ms either side), bass and kick counting double, and the beat is put on the sharpest rise.
 */
function fineTimes(o, frames) {
  const { y, rate, bandOf, win } = o, bins = FRAME / 2, STEP = 32, BACK = 256, K = 10;
  const nb = 36, re = new Float32Array(FRAME), im = new Float32Array(FRAME);
  const bass = new Uint8Array(nb); { const fLo = 35, fHi = rate / 2; for (let b = 0; b < nb; b++) bass[b] = fLo * Math.pow(fHi / fLo, (b + 0.5) / nb) < 220 ? 1 : 0; }
  const spec = (centre, out) => {
    const s0 = centre - FRAME / 2; out.fill(0);
    if (s0 < 0 || s0 + FRAME > y.length) return false;
    for (let i = 0; i < FRAME; i++) { re[i] = y[s0 + i] * win[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < bins; k++) { const b = bandOf[k]; if (b >= 0) out[b] += Math.hypot(re[k], im[k]); }
    for (let b = 0; b < nb; b++) out[b] = Math.log1p(2 * out[b]);
    return true;
  };
  const n = 2 * K + 1 + BACK / STEP, specs = Array.from({ length: n }, () => new Float32Array(nb)), fx = new Float32Array(2 * K + 1);
  return frames.map((f) => {
    const c = f * HOP + FRAME / 2, coarse = c / rate;
    let ok = true; for (let i = 0; i < n; i++) ok = spec(c + (i - K - BACK / STEP) * STEP, specs[i]) && ok;
    if (!ok) return coarse;
    let best = 0, total = 0;
    for (let k = 0; k <= 2 * K; k++) { const now = specs[k + BACK / STEP], was = specs[k]; let v = 0; for (let b = 0; b < nb; b++) { const d = now[b] - was[b]; if (d > 0) v += bass[b] ? 2 * d : d; } fx[k] = v; total += v; if (v > fx[best]) best = k; }
    // Nothing clearly starting here (a held chord, a rest): leave the beat where the first pass put it.
    if (fx[best] < 1.5 * (total / (2 * K + 1)) || best === 0 || best === 2 * K) return coarse;
    const y0 = fx[best - 1], y1 = fx[best], y2 = fx[best + 1], den = y0 - 2 * y1 + y2, d = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0;
    return (c + (best - K + d) * STEP) / rate;
  });
}

/**
 * Even out each steady section. Where its beats sit on an evenly spaced grid (one tempo, or a tempo sliding gently
 * one way) to within 10 ms, they are replaced by that grid — dead even, and finer than any one beat could be timed
 * because it averages them all. Where they don't (a band pushing and pulling), each beat is moved onto the smooth line
 * through its dozen neighbours, which keeps following the music but takes out the beat-to-beat jumps. Sections whose
 * bass falls between the beats and not on them are moved half a beat first.
 * Returns the beat times and which stretches were put on a grid.
 */
function evenOut(times, quiet, envLow, env, frameOf) {
  const secs = tempoSections(times, 0.04, quiet).filter((x) => !x.free && x.beats >= 12);
  const out = times.slice(), grid = [];
  const solve = (xs, ys, deg, wts) => {
    // weighted least squares for a polynomial of degree 1 or 2 (normal equations)
    const m = deg + 1, A = Array.from({ length: m }, () => new Float64Array(m)), B = new Float64Array(m);
    for (let i = 0; i < xs.length; i++) { const w = wts ? wts[i] : 1; if (!w) continue; let pj = 1; for (let j = 0; j < m; j++) { let pk = 1; for (let k = 0; k < m; k++) { A[j][k] += w * pj * pk; pk *= xs[i]; } B[j] += w * pj * ys[i]; pj *= xs[i]; } }
    for (let c = 0; c < m; c++) { let piv = c; for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r; if (Math.abs(A[piv][c]) < 1e-12) return null; [A[c], A[piv]] = [A[piv], A[c]]; [B[c], B[piv]] = [B[piv], B[c]]; for (let r = c + 1; r < m; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < m; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; } }
    const co = new Float64Array(m); for (let c = m - 1; c >= 0; c--) { let v = B[c]; for (let k = c + 1; k < m; k++) v -= A[c][k] * co[k]; co[c] = v / A[c][c]; }
    return co;
  };
  const evalP = (co, x) => { let v = 0, p = 1; for (const c of co) { v += c * p; p *= x; } return v; };
  for (const sc of secs) {
    const idx = []; times.forEach((t, i) => { if (t >= sc.from && t < sc.to) idx.push(i); });
    const n = idx.length; if (n < 12) continue;
    let ts = idx.map((i) => times[i]);
    // Half a beat out? (The bass lands between the beats, and the off-beats are at least as busy as the beats.)
    { let lowOn = 0, lowOff = 0, on = 0, off = 0; for (let k = 0; k + 1 < n; k++) { const f = frameOf(ts[k]), h = frameOf((ts[k] + ts[k + 1]) / 2); lowOn += onAt(envLow, f); lowOff += onAt(envLow, h); on += onAt(env, f); off += onAt(env, h); }
      if (lowOff > 1.4 * lowOn && off > 0.95 * on) ts = ts.map((t, k) => (k + 1 < n ? (t + ts[k + 1]) / 2 : t + (t - ts[k - 1]) / 2)); }
    const xs = ts.map((_, k) => k - (n - 1) / 2);
    let done = false;
    for (const deg of [1, 2]) {
      let wts = null, co = null, res = null;
      for (let pass = 0; pass < 3; pass++) { co = solve(xs, ts, deg, wts); if (!co) break; res = ts.map((t, k) => t - evalP(co, xs[k])); const mad = median(res.map(Math.abs)) || 1e-4; wts = res.map((r) => (Math.abs(r) > 4 * mad ? 0 : 1)); }
      if (!co || !res) continue;
      if (median(res.map(Math.abs)) < 0.010 && res.filter((r) => Math.abs(r) > 0.045).length < 0.08 * n) { idx.forEach((i, k) => { out[i] = evalP(co, xs[k]); }); grid.push([out[idx[0]], out[idx[n - 1]]]); done = true; break; }
    }
    if (done) continue;
    // Not on a grid: the smooth line through each beat's neighbours (six either side, nearer ones counting more).
    const R = 6;
    idx.forEach((i, k) => {
      const a = Math.max(0, k - R), b = Math.min(n - 1, k + R), lx = [], ly = [], lw = [];
      for (let j = a; j <= b; j++) { const d = Math.abs(j - k) / (R + 1), w = Math.pow(1 - d * d * d, 3); lx.push(j - k); ly.push(ts[j]); lw.push(w); }
      const co = solve(lx, ly, 1, lw); out[i] = co ? co[0] : ts[k];
    });
  }
  // (never let two beats cross or touch)
  for (let i = 1; i < out.length; i++) if (out[i] <= out[i - 1] + 0.05) out[i] = out[i - 1] + 0.05;
  return { times: out, grid };
}

function analyse(pcm, sampleRate) {
  const o = onsetStrength(pcm, sampleRate), { env, envLow, fps, rate, lowE, totE } = o;
  if (env.length < fps * 4) return { beats: null, quiet: [], grid: [] };
  let any = 0; for (let i = 0; i < env.length; i++) if (env[i] > 0) any++;
  if (any < 8) return { beats: null, quiet: [], grid: [] };
  const period = tempoCurve(env, fps), first = trackBeats(env, period);
  const quiet = quietSpans(env, fps, period, lowE, totE);
  if (first.length < 8) return { beats: null, quiet, grid: [] };
  // A frame hears a sound start when the start reaches the middle of its window.
  const timeOf = (f) => Math.max(0, (f * HOP + FRAME / 2) / rate), frameOf = (t) => Math.round((t * rate - FRAME / 2) / HOP);
  const level = fixLevels(env, period, first, fps, timeOf, quiet);
  const fine = fineTimes(o, level.frames);
  const even = evenOut(fine, quiet, envLow, env, frameOf);
  return { beats: even.times.map((t) => Math.round(Math.max(0, t) * 1000) / 1000), quiet, grid: even.grid.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]), levelsChanged: level.changed };
}
if (typeof self !== 'undefined' && typeof module === 'undefined') self.onmessage = (e) => {
  const { id, pcm, sampleRate } = e.data;
  try { self.postMessage({ id, ...analyse(pcm, sampleRate) }); } catch (err) { self.postMessage({ id, beats: null, quiet: [], grid: [], error: String(err && err.message || err) }); }
};
if (typeof module !== 'undefined') module.exports = { analyse, onsetStrength, tempoCurve, trackBeats, quietSpans, fixLevels, fineTimes, evenOut, tempoSections, HOP, FRAME };
