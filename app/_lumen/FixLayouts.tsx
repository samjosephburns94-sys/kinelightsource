'use client';
import { Check, Search, TriangleAlert, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLumen } from './context';
import { caps } from './roles';
import { fixtureFromProfile } from './store';
import type { Fixture, Profile } from './types';

/**
 * Lights patched with a blank layout ("Channel 1, Channel 2…", e.g. from a patch import that couldn't match them):
 * Kinelight can't tell which channel is the dimmer, colour or pan, so faders, masters and blackout can't touch them.
 * This finds each type in the library (same channel count first) and swaps the real layout in — number, name,
 * universe, address and stage position stay as they are.
 */
export const hasNoLayout = (f: Fixture) => {
  if (f.kind === 'sfx' || f.channels < 2) return false;
  const c = caps(f);
  return !c.intensity.length && !c.hasColor && !c.hasPosition;
};

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);
const nums = (s: string) => (norm(s).match(/\d+/g) || []).join(',');
function nameScore(f: Fixture, p: Profile) {
  const a = words(`${f.model}`), b = new Set(words(`${p.name}`)), mb = norm(f.manufacturer), pm = norm(p.manufacturer);
  if (!a.length) return 0;
  let hit = 0; for (const w of a) if (b.has(w)) hit++;
  let s = hit / Math.max(a.length, b.size);
  if (norm(f.model).replace(/[^a-z0-9]/g, '') === norm(p.name).replace(/[^a-z0-9]/g, '')) s += 1;
  if (mb && (pm.includes(mb) || mb.includes(pm))) s += 0.3;
  return s;
}
export function bestMode(f: Fixture, p: Profile) {
  let best = -1, bestS = -Infinity;
  p.modes.forEach((m, i) => {
    const n = m.channelNames?.length || m.channels;
    let s = n === f.channels ? 10 : -Math.abs(n - f.channels) / 10;
    const a = new Set(words(f.mode)); for (const w of words(m.name)) if (a.has(w)) s += 1;
    if (nums(m.name) === nums(f.mode) || nums(m.name).endsWith(nums(f.mode).split(',').pop() || '~')) s += 2;
    if (s > bestS) { bestS = s; best = i; }
  });
  return best;
}
export const modeChs = (p: Profile, i: number) => p.modes[i]?.channelNames?.length || p.modes[i]?.channels || 0;
type Pick = { profile: Profile | null; mode: number };

export default function FixLayouts({ onClose }: { onClose: () => void }) {
  const L = useLumen();
  const library = useMemo(() => L.allProfiles.filter((p) => p.source !== 'Custom' && !p.fixtureKey.startsWith('import-') && p.modes.length), [L.allProfiles]);
  const types = useMemo(() => {
    const m = new Map<string, { key: string; f: Fixture; ids: number[] }>();
    for (const f of L.show.fixtures) if (hasNoLayout(f)) { const k = `${f.manufacturer}|${f.model}|${f.mode}|${f.channels}`; const t = m.get(k); if (t) t.ids.push(f.id); else m.set(k, { key: k, f, ids: [f.id] }); }
    return [...m.values()];
  }, [L.show.fixtures]);
  const guess = useMemo(() => Object.fromEntries(types.map((t) => {
    let best: Profile | null = null, s = 0.34;
    for (const p of library) { const v = nameScore(t.f, p); if (v > s) { s = v; best = p; } }
    return [t.key, { profile: best, mode: best ? bestMode(t.f, best) : 0 } as Pick];
  })), [types, library]);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [skip, setSkip] = useState<Record<string, boolean>>({});
  const [searching, setSearching] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const pickOf = (k: string) => picks[k] || guess[k] || { profile: null, mode: 0 };
  const ready = types.filter((t) => !skip[t.key] && pickOf(t.key).profile);
  const results = useMemo(() => {
    if (!searching) return [];
    const t = types.find((x) => x.key === searching); const w = words(q || t?.f.model || '');
    if (!w.length) return [];
    return library.map((p) => { const hay = norm(`${p.manufacturer} ${p.name}`); let s = 0; for (const x of w) if (hay.includes(x)) s++; return [p, s] as const; })
      .filter(([, s]) => s === w.length).sort((a, b) => a[0].name.length - b[0].name.length).slice(0, 12).map(([p]) => p);
  }, [searching, q, library, types]);
  const apply = () => {
    const swap = new Map<number, Fixture>();
    for (const t of ready) {
      const { profile, mode } = pickOf(t.key);
      for (const id of t.ids) {
        const f = L.show.fixtures.find((x) => x.id === id)!;
        const nf = fixtureFromProfile(profile!, mode, { id: f.id, fid: f.fid, universe: f.universe, address: f.address, name: f.name });
        const { model, manufacturer, mode: md, channels, channelNames, homeValues, homeV, roles, kind, color, ranges, rangesV, panRange, tiltRange, beam, weight, sfx } = nf;
        swap.set(id, { ...f, model, manufacturer, mode: md, channels, channelNames, homeValues, homeV, roles, kind, color, ranges, rangesV, panRange, tiltRange, beam, ...(weight ? { weight } : {}), ...(sfx ? { sfx } : {}) });
      }
    }
    const n = swap.size;
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => swap.get(f.id) || f) }));
    L.notify(`${n} light${n === 1 ? '' : 's'} now have their real channel layout — faders, masters and blackout reach them`);
    onClose();
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal fix-layouts" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Fix lights with no channel layout">
        <div className="fl-head">
          <div><h2>Give these lights their real channel layout</h2><p>They were patched with blank channels, so Kinelight can’t find their dimmer, colour or position — faders, the grand master and blackout can’t touch them. Pick each one’s profile; numbers, names, addresses and positions stay the same.</p></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="fl-list">
          {types.map((t) => {
            const pk = pickOf(t.key), p = pk.profile, same = p && modeChs(p, pk.mode) === t.f.channels;
            return (
              <div key={t.key} className={'fl-row' + (skip[t.key] ? ' skipped' : '')}>
                <div className="fl-from"><b>{t.ids.length} × {t.f.model}</b><small>{t.f.manufacturer} · {t.f.mode} · {t.f.channels} ch</small></div>
                <span className="fl-arrow">→</span>
                <div className="fl-to">
                  {searching === t.key ? (
                    <div className="fl-search">
                      <label><Search size={13} /><input autoFocus value={q} placeholder={t.f.model} onChange={(e) => setQ(e.target.value)} /></label>
                      <div className="fl-results">{results.map((r) => <button key={r.manufacturer + r.fixtureKey} onClick={() => { setPicks((x) => ({ ...x, [t.key]: { profile: r, mode: bestMode(t.f, r) } })); setSearching(null); setQ(''); }}>{r.manufacturer} {r.name}<small>{r.modes.length} mode{r.modes.length > 1 ? 's' : ''}</small></button>)}{!results.length && <span className="muted-note">No match — try fewer words</span>}</div>
                    </div>
                  ) : p ? (
                    <>
                      <button className="fl-profile" onClick={() => { setSearching(t.key); setQ(''); }} title="Choose a different profile">{p.manufacturer} {p.name}</button>
                      <select value={pk.mode} onChange={(e) => setPicks((x) => ({ ...x, [t.key]: { profile: p, mode: Number(e.target.value) } }))} aria-label="Mode">
                        {p.modes.map((m, i) => <option key={m.name + i} value={i}>{m.name} · {modeChs(p, i)} ch</option>)}
                      </select>
                      {same ? <span className="fl-ok"><Check size={13} />same {t.f.channels} channels</span> : <span className="fl-warn"><TriangleAlert size={13} />{modeChs(p, pk.mode)} ch, not {t.f.channels} — check the light’s mode</span>}
                    </>
                  ) : <button className="fl-profile none" onClick={() => { setSearching(t.key); setQ(''); }}>No match found — search the library…</button>}
                </div>
                <label className="check fl-skip"><input type="checkbox" checked={!!skip[t.key]} onChange={(e) => setSkip((x) => ({ ...x, [t.key]: e.target.checked }))} />Skip</label>
              </div>
            );
          })}
        </div>
        <div className="fl-foot">
          <span className="muted-note">You can Undo this.</span>
          <button className="fl-cancel" onClick={onClose}>Not now</button>
          <button className="fl-apply" disabled={!ready.length} onClick={apply}>Fix {ready.reduce((n, t) => n + t.ids.length, 0)} lights</button>
        </div>
      </div>
    </div>
  );
}
