'use client';
import { Move, Palette, Plus, SlidersHorizontal, Sparkles, Sun, X } from 'lucide-react';
import { useState } from 'react';
import { useLumen } from './context';
import { beatChoices, categoryOf, defaultEffect, effectCatalog } from './effects';
import { caps } from './roles';
import type { Effect, EffectCategory, Fixture, SpreadPattern, WaveShape } from './types';
import { Button, Segmented, Slider } from './ui';

const icons: Record<EffectCategory, typeof Sun> = { dimmer: Sun, color: Palette, position: Move };
/** How the effect travels across the lights (or a bar's cells). */
const directions: [string, string, SpreadPattern, 1 | -1][] = [['ltr', 'Left → right', 'linear', 1], ['rtl', 'Right → left', 'linear', -1], ['centre', 'Centre out', 'centre', 1], ['edges', 'Outside in', 'edges', 1], ['oddEven', 'Odd / even', 'oddEven', 1], ['random', 'Random', 'random', 1]];
const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Dimmer, colour and pan/tilt effects for the selection. One of each can run at once, on top of each other. */
export default function EffectsPanel({ fixtures }: { fixtures: Fixture[] }) {
  const L = useLumen();
  const ids = fixtures.map((f) => f.id);
  const can: Record<EffectCategory, Fixture[]> = {
    dimmer: fixtures,
    color: fixtures.filter((f) => caps(f).hasColor),
    position: fixtures.filter((f) => caps(f).hasPosition),
  };
  const mine = (cat: EffectCategory) => L.effects.find((e) => e.attr !== 'channel' && categoryOf(e.type) === cat && sameSet(e.fixtureIds, can[cat].map((f) => f.id)));
  const update = (id: number, patch: Partial<Effect>) => L.setEffects((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  return (
    <div className="prog-scroll">
      <p className="muted-note">Run a dimmer, a colour and a pan/tilt effect at the same time. Fixtures are counted left to right across the stage.</p>
      {(Object.keys(effectCatalog) as EffectCategory[]).map((cat) => {
        const Icon = icons[cat];
        const list = can[cat];
        const fx = mine(cat);
        if (!list.length) return <section className="prog-card fx-card disabled" key={cat}><h3><Icon size={14} />{effectCatalog[cat].label}<small>none of these fixtures can</small></h3></section>;
        return (
          <section className={'prog-card fx-card' + (fx ? ' on' : '')} key={cat}>
            <h3><Icon size={14} />{effectCatalog[cat].label}{fx && <button className="fx-off" onClick={() => L.setEffects((l) => l.filter((e) => e.id !== fx.id))}>Stop</button>}</h3>
            <div className="fx-grid">{effectCatalog[cat].types.map(([type, label, hint]) => (
              <button key={type} title={hint} className={fx?.type === type ? 'active' : ''} onClick={() => L.setEffects((l) => {
                const rest = l.filter((e) => e !== fx);
                if (fx?.type === type) return rest;
                const base = defaultEffect(type, list.map((f) => f.id));
                return [...rest, fx ? { ...base, speed: fx.speed, size: fx.size, spread: fx.spread, blocks: fx.blocks, wings: fx.wings, beats: fx.beats, direction: fx.direction, colors: fx.colors } : base];
              })}>{label}</button>
            ))}</div>
            {fx && <EffectControls fx={fx} update={(p) => update(fx.id, p)} count={list.length} />}
          </section>
        );
      })}
      <CustomEffects fixtures={fixtures} />
      {L.effects.length > 0 && <section className="prog-card">
        <h3><Sparkles size={14} />All running effects</h3>
        {L.effects.map((e) => (
          <div className={'fx-running' + (sameSet(e.fixtureIds, ids) || fixtures.some((f) => e.fixtureIds.includes(f.id)) ? ' here' : '')} key={e.id} onContextMenu={(ev) => {
            const set = (p: Partial<typeof e>) => L.setEffects((l) => l.map((x) => (x.id === e.id ? { ...x, ...p } : x)));
            const speed = (k: number) => (e.beats ? set({ beats: Math.max(0.125, Math.min(64, e.beats / k)) }) : set({ speed: Math.max(0.02, Math.min(30, e.speed * k)) }));
            L.openMenu(ev, 'Effect', [
              { label: 'Stop', run: () => L.setEffects((l) => l.filter((x) => x.id !== e.id)) },
              { label: 'Select its lights', run: () => L.select(e.fixtureIds) },
              'sep',
              { label: 'Faster (×2)', run: () => speed(2) }, { label: 'Slower (÷2)', run: () => speed(0.5) },
              { label: `Move it to the ${fixtures.length} selected lights`, disabled: !fixtures.length, run: () => set({ fixtureIds: fixtures.map((f) => f.id) }) },
              { label: `Copy it to the ${fixtures.length} selected lights`, disabled: !fixtures.length, run: () => L.setEffects((l) => [...l, { ...JSON.parse(JSON.stringify(e)), id: Date.now(), fixtureIds: fixtures.map((f) => f.id) }]) },
              'sep',
              { label: 'Stop all effects', danger: true, run: () => L.setEffects(() => []) },
            ]);
          }}>
            <span>{e.attr === 'channel' ? e.channel : e.type === 'colorFlicker' ? 'Colour flicker' : effectCatalog[categoryOf(e.type)].types.find((t) => t[0] === e.type)?.[1]}</span>
            <small>{e.attr === 'channel' ? 'Your own' : effectCatalog[categoryOf(e.type)].label} · {e.fixtureIds.length} fx · {e.beats ? `${beatChoices.find((b) => b[0] === e.beats)?.[1] ?? e.beats} beat` : `${e.speed.toFixed(2)} Hz`}</small>
            <button className="icon-btn" onClick={() => L.select(e.fixtureIds)} title="Select these fixtures"><Move size={13} /></button>
            <button className="icon-btn" onClick={() => L.setEffects((l) => l.filter((x) => x.id !== e.id))} title="Stop"><X size={13} /></button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => L.setEffects(() => [])}>Stop all effects</Button>
      </section>}
    </div>
  );
}

function EffectControls({ fx, update, count }: { fx: Effect; update: (p: Partial<Effect>) => void; count: number }) {
  const L = useLumen();
  const synced = !!fx.beats;
  return (
    <div className="fx-controls">
      <div className="fx-rate">
        <Segmented value={synced ? 'beat' : 'free'} onChange={(v) => update({ beats: v === 'beat' ? 1 : null })} options={[['free', 'Free'], ['beat', `BPM ${Math.round(L.tempo.bpm)}`]]} />
        {synced
          ? <div className="chip-row" role="group" aria-label="Beats per cycle">{beatChoices.map(([b, label]) => <button key={b} className={fx.beats === b ? 'active' : ''} onClick={() => update({ beats: b })}>{label}</button>)}<em>beats</em></div>
          : <Slider label="Speed" value={fx.speed} min={0.05} max={8} step={0.01} onChange={(v) => update({ speed: v })} display={`${fx.speed.toFixed(2)} Hz`} />}
      </div>
      <Slider label="Size" value={fx.size} onChange={(v) => update({ size: v })} display={`${Math.round(fx.size * 100)}%`} />
      <Slider label="Spread" value={fx.spread} onChange={(v) => update({ spread: v })} display={fx.spread === 0 ? 'all' : `${Math.round(fx.spread * 100)}%`} />
      {count > 1 && <div className="fx-split">
        <label>Groups<div className="chip-row">{[1, 2, 3, 4].map((n) => <button key={n} disabled={n > count} className={(fx.blocks || 1) === n ? 'active' : ''} onClick={() => update({ blocks: n })} title={n === 1 ? 'Every fixture on its own' : `Fixtures move together in ${n}s`}>{n}</button>)}</div></label>
        <label>Wings<div className="chip-row">{[1, 2, 3, 4].map((n) => <button key={n} disabled={n > count} className={(fx.wings || 1) === n ? 'active' : ''} onClick={() => update({ wings: n })} title={n === 1 ? 'Straight across' : `Mirrored in ${n} wings`}>{n}</button>)}</div></label>
      </div>}
      {count > 1 && <div className="fx-pattern">
        <span>Direction</span>
        <div className="chip-row wrap" role="group" aria-label="Direction">{directions.map(([k, label, pattern, dir]) => {
          const on = (fx.pattern || 'linear') === pattern && (pattern !== 'linear' || (fx.direction || 1) === dir);
          return <button key={k} className={on ? 'active' : ''} onClick={() => update({ pattern, direction: dir })}>{label}</button>;
        })}</div>
      </div>}
      {(fx.type === 'twoColor' || fx.type === 'colorChase' || fx.type === 'colorFlicker') && <div className="fx-colors">
        {[0, 1].map((k) => <label key={k}>Colour {k ? 'B' : 'A'}<input type="color" value={fx.colors?.[k] || '#ffffff'} onChange={(e) => { const c = [...(fx.colors || ['#ff0040', '#0040ff'])] as [string, string]; c[k] = e.target.value; update({ colors: c }); }} /></label>)}
      </div>}
    </div>
  );
}

const shapes: [WaveShape, string][] = [['sine', 'Smooth'], ['triangle', 'Up & down'], ['saw', 'Ramp'], ['square', 'Jump'], ['pulse', 'Pulse'], ['random', 'Random']];

/** Your own effects: pick any channel of the selected lights and swing it between two values. */
function CustomEffects({ fixtures }: { fixtures: Fixture[] }) {
  const L = useLumen();
  const [adding, setAdding] = useState(false);
  const names: string[] = [];
  for (const f of fixtures) for (const n of f.channelNames) if (!names.includes(n)) names.push(n);
  const ids = fixtures.map((f) => f.id);
  const list = L.effects.filter((e) => e.attr === 'channel' && e.fixtureIds.some((id) => ids.includes(id)));
  const update = (id: number, patch: Partial<Effect>) => L.setEffects((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const add = (channel: string) => {
    const on = fixtures.filter((f) => f.channelNames.includes(channel));
    const fx: Effect = { ...defaultEffect('wave', on.map((f) => f.id)), attr: 'channel', channel, shape: 'sine', between: [0, 255], size: 1, speed: 0.5, spread: 0 };
    L.setEffects((l) => [...l.filter((e) => !(e.attr === 'channel' && e.channel === channel && sameSet(e.fixtureIds, fx.fixtureIds))), fx]);
    setAdding(false);
  };
  return (
    <section className={'prog-card fx-card' + (list.length ? ' on' : '')}>
      <h3><SlidersHorizontal size={14} />Create your own</h3>
      {list.map((fx) => {
        const f = fixtures.find((x) => fx.fixtureIds.includes(x.id) && x.channelNames.includes(fx.channel || ''));
        const ranges = f ? f.ranges?.[f.channelNames.indexOf(fx.channel || '')] || [] : [];
        const [a, b] = fx.between || [0, 255];
        const label = (v: number) => ranges.find((r) => v >= r.d[0] && v <= r.d[1])?.l || String(v);
        return (
          <div className="fx-own" key={fx.id}>
            <div className="fx-own-head"><strong>{fx.channel}</strong><small>{fx.fixtureIds.length} light{fx.fixtureIds.length > 1 ? 's' : ''}</small><button className="fx-off" onClick={() => L.setEffects((l) => l.filter((e) => e.id !== fx.id))}>Stop</button></div>
            <div className="chip-row" role="group" aria-label="Shape">{shapes.map(([k, t]) => <button key={k} className={(fx.shape || 'sine') === k ? 'active' : ''} onClick={() => update(fx.id, { shape: k })}>{t}</button>)}</div>
            <Slider label="From" value={a / 255} onChange={(v) => update(fx.id, { between: [Math.round(v * 255), b] })} display={label(a)} />
            <Slider label="To" value={b / 255} onChange={(v) => update(fx.id, { between: [a, Math.round(v * 255)] })} display={label(b)} />
            <EffectControls fx={fx} update={(p) => update(fx.id, p)} count={fx.fixtureIds.length} />
          </div>
        );
      })}
      {adding
        ? <div className="fx-own-pick"><p className="muted-note">Pick the channel to put an effect on:</p><div className="chip-row wrap">{names.map((n) => <button key={n} onClick={() => add(n)}>{n}</button>)}</div><Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></div>
        : <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus size={13} />Add an effect on a channel</Button>}
    </section>
  );
}
