'use client';
import FidField from './FidField';
import { AlertTriangle, ArrowDown, ArrowUp, Cloud, Fan, Flame, Layers, Lock, PartyPopper, Plus, Trash2, ShieldCheck, Snowflake, Sparkles, ToggleRight, Wind } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLumen, usePageMenu } from './context';
import { baseValues } from './engine';
import { setChannelByName } from './prog';
import { isHybrid, isSfx, atmosTypes, AUTO_DISARM_MS, chanAddress, channelUse, chanUseLabels, isFiring, outputChannels, pyroTypes, sfxConfig, sfxLabels, type ChanUse, type SfxConfig, type SfxType } from './sfx';
import type { Fixture, Group } from './types';
import { Button, Empty, PageHead, Slider } from './ui';

const sfxIcon: Record<SfxType, typeof Flame> = { pyro: Sparkles, flame: Flame, confetti: PartyPopper, co2: Snowflake, spark: Sparkles, switch: ToggleRight, wind: Fan, haze: Cloud, fog: Wind, bubble: Cloud };

export default function SfxPage() {
  const L = useLumen();
  const devices = L.show.fixtures.filter(isSfx);
  const firing = devices.filter((f) => isFiring(sfxConfig(f).type));
  const atmos = devices.filter((f) => !isFiring(sfxConfig(f).type));
  const armedCount = firing.filter((f) => L.sfx.armedIds.includes(f.id)).length;
  usePageMenu(() => [
    { label: 'Make everything safe (disarm)', disabled: !L.sfx.armed, run: () => L.sfx.setArmed(false) },
    { label: 'Stop all smoke, haze and fans', run: () => { L.engine.sfxHold.clear(); L.notify('Special effects stopped'); } },
  ]);

  return (
    <div className="page">
      <PageHead eyebrow="PYRO & SPECIAL EFFECTS" title="Pyro & Special Effects" text="Pyro on the left: armed, then fired. Special effects on the right: smoke, haze and fans, set to a level.">
        <Button variant="outline" onClick={() => L.go('patch')}>Device settings in Patch</Button>
      </PageHead>

      {!devices.length ? <Empty icon={<Flame size={20} />} title="No pyro or special effects patched" text="Pyro: switch packs, launchers, flame projectors, confetti, CO₂ jets, cold spark. Special effects: smoke machines, hazers, fans. Quick patch understands “4 way switch pack”, “2 confetti launcher” or “hazer”.">
        <Button onClick={() => L.go('patch')}>Go to Patch</Button>
      </Empty> : <div className="sfx-split">
        <section className="sfx-col pyro-col" aria-label="Pyro">
          <div className="sfx-col-head"><Flame size={20} /><div><h2>Pyro</h2><p>Switch packs, launchers, flame, confetti, CO₂ jets and cold spark. Arm the system, arm each device, then fire. Nothing fires from looks, cues, effects or group faders.</p></div><span className="sfx-count">{firing.length}</span></div>
          <div className="safety-note"><AlertTriangle size={16} /><span>Kinelight is not a certified pyrotechnic firing system. Use each device&apos;s own hardware interlock and a licensed operator, and keep the area clear before arming.</span></div>
          {firing.length ? <>
            <MasterArm armedCount={armedCount} total={firing.length} />
            <MasterSafety />
            <div className="sfx-grid">{firing.map((f) => <FireCard key={f.id} f={f} />)}</div>
            {firing.length > 1 && <FireAll devices={firing} />}
          </> : <p className="sfx-col-empty">No pyro patched. Patch a switch pack or launcher — or set a device&apos;s type in Patch.</p>}
        </section>
        <section className="sfx-col fx-col" aria-label="Special effects">
          <div className="sfx-col-head"><Cloud size={20} /><div><h2>Special effects</h2><p>Smoke machines, hazers, fans and bubbles. <b>Fixed</b> channels (a fan) are set here and stay; <b>Timeline</b> channels (haze output) are what you play on the Shows timeline. Not armed, and they ignore the Grand Master and Blackout.</p></div><span className="sfx-count">{atmos.length}</span></div>
          {atmos.length ? <div className="atmos-grid">{atmos.map((f) => <AtmosCard key={f.id} f={f} />)}</div>
            : <p className="sfx-col-empty">No special effects patched. Patch a hazer, smoke machine or fan.</p>}
        </section>
      </div>}
      {devices.length > 0 && <SfxGroups devices={devices} />}
    </div>
  );
}

/** One DMX channel that's held high only while the system is armed: a master enable for the whole firing system. */
function MasterSafety() {
  const L = useLumen();
  const ps = L.show.pyroSafety || { on: false, universe: L.show.universes[0]?.id ?? 0, address: 512, value: 255 };
  const set = (patch: Partial<typeof ps>) => L.setShow((s) => ({ ...s, pyroSafety: { ...ps, ...patch } }));
  const live = ps.on && L.sfx.armed;
  // Anything else patched on that address would fight it.
  const clash = ps.on ? L.show.fixtures.find((f) => f.universe === ps.universe && ps.address >= f.address && ps.address < f.address + f.channels) : undefined;
  return (
    <section className={'master-safety' + (live ? ' live' : '')}>
      <label className="check"><input type="checkbox" checked={ps.on} onChange={(e) => set({ on: e.target.checked })} /><span><b>Master safety channel</b><small>One DMX channel held up only while the system is armed. It drops to 0 the moment you disarm or black out.</small></span></label>
      {ps.on && <div className="master-safety-row">
        <label>Universe<select value={ps.universe} onChange={(e) => set({ universe: Number(e.target.value) })}>{L.show.universes.map((u) => <option key={u.id} value={u.id}>{u.name || `Universe ${u.id + 1}`}</option>)}</select></label>
        <label>DMX address<input type="number" min={1} max={512} value={ps.address} onChange={(e) => set({ address: Math.max(1, Math.min(512, Math.round(Number(e.target.value)) || 1)) })} /></label>
        <label>Level when armed<input type="number" min={1} max={100} value={Math.round((ps.value / 255) * 100)} onChange={(e) => set({ value: Math.round((Math.max(1, Math.min(100, Number(e.target.value) || 100)) / 100) * 255) })} />%</label>
        <span className={'master-safety-state' + (live ? ' on' : '')}>{live ? `Sending ${Math.round((ps.value / 255) * 100)}%` : 'Sending 0 (safe)'}</span>
      </div>}
      {clash && <p className="sfx-warn"><AlertTriangle size={14} />{clash.name} is patched over this address. Give the safety channel an address of its own.</p>}
    </section>
  );
}

/** Groups of pyro and special-effect devices: pick one on a Pyro & SFX timeline event to run them together. */
function SfxGroups({ devices }: { devices: Fixture[] }) {
  const L = useLumen();
  const ids = new Set(devices.map((f) => f.id));
  const groups = L.show.groups.filter((g) => g.fixtureIds.length > 0 && g.fixtureIds.every((id) => ids.has(id)));
  const [open, setOpen] = useState<number | null>(null);
  // A new, still-empty group isn't "all pyro" yet, so it's kept open by id until it has devices.
  const editing = open != null ? L.show.groups.find((g) => g.id === open) : undefined;
  const update = (id: number, patch: Partial<Group>) => L.setShow((s) => ({ ...s, groups: s.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
  const create = () => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    L.setShow((s) => ({ ...s, groups: [...s.groups, { id, name: `Pyro group ${groups.length + 1}`, color: '#ff6b3d', fixtureIds: [], master: 1 }] }));
    setOpen(id);
  };
  const move = (g: Group, i: number, by: number) => { const list = [...g.fixtureIds], j = i + by; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; update(g.id, { fixtureIds: list }); };
  const shown = editing && !groups.includes(editing) ? [...groups, editing] : groups;
  return (
    <section className="sfx-groups" aria-label="Pyro and special-effect groups">
      <div className="sfx-col-head"><Layers size={20} /><div><h2>Groups</h2><p>Put devices together — all the flames, the downstage jets — then choose the group on a Pyro &amp; SFX event on the timeline to run them as one. Pyro in a group still only fires when it&apos;s armed.</p></div>
        <Button onClick={create}><Plus size={15} />New group</Button></div>
      {!shown.length ? <p className="sfx-col-empty">No groups yet. Press New group, name it and tick the devices that go in it.</p> : <div className="sfx-group-list">
        {shown.map((g) => {
          const isOpen = open === g.id, members = g.fixtureIds.map((id) => devices.find((f) => f.id === id)).filter((f): f is Fixture => !!f);
          const pyro = members.filter((f) => isFiring(sfxConfig(f).type)).length;
          return (
            <article className={'sfx-group' + (isOpen ? ' open' : '')} key={g.id}>
              <header>
                <input className="sfx-group-name" value={g.name} onChange={(e) => update(g.id, { name: e.target.value })} aria-label="Group name" />
                <small>{members.length ? `${members.length} device${members.length > 1 ? 's' : ''}${pyro ? ` · ${pyro} pyro` : ''}${members.length - pyro ? ` · ${members.length - pyro} special effect${members.length - pyro > 1 ? 's' : ''}` : ''}` : 'Empty — tick devices below'}</small>
                <button className="chip-btn" onClick={() => setOpen(isOpen ? null : g.id)}>{isOpen ? 'Done' : 'Edit'}</button>
                <button className="delete-button" aria-label={`Delete ${g.name}`} onClick={() => { if (window.confirm(`Delete the group “${g.name}”? Timeline events that use it will do nothing until you choose something else. You can Undo.`)) { L.setShow((s) => ({ ...s, groups: s.groups.filter((x) => x.id !== g.id) })); if (isOpen) setOpen(null); } }}><Trash2 size={14} /></button>
              </header>
              {!isOpen ? members.length > 0 && <p className="sfx-group-members">{members.map((f) => f.name).join(' · ')}</p> : <>
                {members.length > 1 && <ol className="sfx-group-order">{members.map((f, i) => <li key={f.id}><span>{f.name}</span><button className="link-btn" disabled={i === 0} onClick={() => move(g, g.fixtureIds.indexOf(f.id), -1)} aria-label="Earlier"><ArrowUp size={13} /></button><button className="link-btn" disabled={i === members.length - 1} onClick={() => move(g, g.fixtureIds.indexOf(f.id), 1)} aria-label="Later"><ArrowDown size={13} /></button></li>)}</ol>}
                <div className="sfx-group-pick">{devices.map((f) => { const inIt = g.fixtureIds.includes(f.id); return (
                  <label key={f.id} className={'check' + (inIt ? ' on' : '')}><input type="checkbox" checked={inIt} onChange={() => update(g.id, { fixtureIds: inIt ? g.fixtureIds.filter((x) => x !== f.id) : [...g.fixtureIds, f.id] })} /><span>{f.name}<small>{sfxLabels[sfxConfig(f).type]} · U{f.universe + 1}.{f.address}</small></span></label>); })}</div>
              </>}
            </article>
          );
        })}
      </div>}
    </section>
  );
}

function MasterArm({ armedCount, total }: { armedCount: number; total: number }) {
  const L = useLumen();
  const [hold, setHold] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!L.sfx.armed) return;
    const t = setInterval(() => setLeft(Math.max(0, L.sfx.armedAt + AUTO_DISARM_MS - Date.now())), 500);
    return () => clearInterval(t);
  }, [L.sfx.armed, L.sfx.armedAt]);
  // Hold for 1.2 s, then let go to arm — arming on release means the Disarm button can't be hit by the same press.
  const start = (e?: React.PointerEvent) => {
    if (L.sfx.armed || timer.current) return;
    if (e) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const t0 = performance.now();
    timer.current = setInterval(() => setHold(Math.min(1, (performance.now() - t0) / 1200)), 30);
  };
  const stop = (commit: boolean) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (commit && hold >= 1) L.sfx.setArmed(true);
    setHold(0);
  };
  return (
    <section className={'master-arm' + (L.sfx.armed ? ' armed' : '')}>
      <div className="arm-status">
        {L.sfx.armed ? <AlertTriangle size={26} /> : <ShieldCheck size={26} />}
        <div><strong>{L.sfx.armed ? 'SYSTEM ARMED' : 'System safe'}</strong>
          <small>{L.sfx.armed ? `${armedCount} of ${total} devices armed · auto-disarms in ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` : `${armedCount} of ${total} devices selected to arm · hold the button to arm`}</small></div>
      </div>
      {L.sfx.armed
        ? <button className="disarm-btn" onClick={() => { if (Date.now() - L.sfx.armedAt > 700) L.sfx.setArmed(false); }}><Lock size={18} />Disarm all</button>
        : <button className={'arm-btn' + (hold >= 1 ? ' ready' : '')} onPointerDown={start} onPointerUp={() => stop(true)} onPointerCancel={() => stop(false)} aria-label="Hold to arm the pyro system (mouse, or hold Enter)"
          onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); start(); } }} onKeyUp={(e) => { if ((e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); stop(true); } }} onBlur={() => stop(false)}><span className="arm-fill" style={{ width: `${hold * 100}%` }} /><span className="arm-label">{hold >= 1 ? 'Release to arm' : 'Hold to arm'}</span></button>}
    </section>
  );
}

function FireCard({ f }: { f: Fixture }) {
  const L = useLumen();
  const cfg = sfxConfig(f);
  const Icon = sfxIcon[cfg.type];
  const deviceArmed = L.sfx.armedIds.includes(f.id);
  const live = L.sfx.armed && deviceArmed;
  const firing = L.sfx.firingIds.includes(f.id);
  return (
    <article className={'fire-card' + (deviceArmed ? ' selected' : '') + (live ? ' live' : '') + (firing ? ' firing' : '')} onContextMenu={(e) => L.openMenu(e, f.name, [
      { label: deviceArmed ? 'Make this device safe' : 'Arm this device', hint: 'Firing is only ever from the FIRE button', run: () => L.sfx.toggleDevice(f.id) },
      { label: 'Open fixture…', run: () => L.openFixture(f.id) },
      { label: 'Select it', run: () => L.select([f.id]) },
    ])}>
      <header><Icon size={18} /><div><strong>{f.name}</strong><small>{f.fid} · {sfxLabels[cfg.type]} · U{f.universe + 1}.{f.address}</small></div></header>
      <label className="arm-toggle"><input type="checkbox" checked={deviceArmed} onChange={() => L.sfx.toggleDevice(f.id)} /><span>{deviceArmed ? 'Armed' : 'Safe'}</span></label>
      <button className="fire-btn" disabled={!live}
        onPointerDown={(e) => { if (e.button !== 0) return; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); L.sfx.fire(f.id, true); }}
        onPointerUp={() => cfg.mode === 'hold' && L.sfx.fire(f.id, false)} onPointerCancel={() => L.sfx.fire(f.id, false)}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); L.sfx.fire(f.id, true); } }} onKeyUp={(e) => { if ((e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (cfg.mode === 'hold') L.sfx.fire(f.id, false); } }} onBlur={() => cfg.mode === 'hold' && firing && L.sfx.fire(f.id, false)}>
        {firing ? 'FIRING' : cfg.mode === 'hold' ? 'HOLD TO FIRE' : `FIRE · ${cfg.pulseMs} ms`}
      </button>
      {outputChannels(f, cfg).length > 1 && <div className="circuit-row" aria-label="Fire one circuit">
        {outputChannels(f, cfg).map((ch) => <button key={ch} className="circuit-btn" disabled={!live} title={`${f.channelNames[ch]} · DMX ${chanAddress(f, ch)}`}
          onPointerDown={(e) => { if (e.button !== 0) return; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); L.sfx.fireCh(f.id, ch, true); }} onPointerUp={() => L.sfx.fireCh(f.id, ch, false)} onPointerCancel={() => L.sfx.fireCh(f.id, ch, false)}>
          <b>{ch + 1}</b><span>{f.channelNames[ch]}</span></button>)}
      </div>}
      <ChannelUses f={f} />
    </article>
  );
}

function FireAll({ devices }: { devices: Fixture[] }) {
  const L = useLumen();
  const live = devices.filter((f) => L.sfx.armed && L.sfx.armedIds.includes(f.id));
  return (
    <div className="fire-all">
      <span>{live.length ? live.length > 1 ? `${live.length} armed devices fire together` : '1 armed device fires' : 'Arm devices to fire them together'}</span>
      <button className="fire-btn" disabled={!live.length} onPointerDown={(e) => { if (e.button === 0) live.forEach((f) => L.sfx.fire(f.id, true)); }} onPointerUp={() => live.forEach((f) => sfxConfig(f).mode === 'hold' && L.sfx.fire(f.id, false))}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); live.forEach((f) => L.sfx.fire(f.id, true)); } }} onKeyUp={(e) => { if ((e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); live.forEach((f) => sfxConfig(f).mode === 'hold' && L.sfx.fire(f.id, false)); } }}>FIRE ALL ARMED</button>
    </div>
  );
}

function AtmosCard({ f }: { f: Fixture }) {
  const L = useLumen();
  const cfg = sfxConfig(f);
  const Icon = sfxIcon[cfg.type];
  const v = baseValues(f, L.prog);
  // The main output channel (smoke / haze output, fan speed) gets quick levels.
  const main = f.channelNames[cfg.fireChannel];
  const mainFixed = channelUse(f, cfg.fireChannel, cfg) === 'fixed';
  const level = Math.round((((mainFixed ? cfg.fixed?.[cfg.fireChannel] : v[cfg.fireChannel]) || 0) / 255) * 100);
  const set = (name: string, value: number) => L.setProg((p) => setChannelByName(p, [f], name, value));
  // A fixed main channel (a fan) keeps its level in the device itself; a timeline one is a live level.
  const setMain = (value: number) => (mainFixed ? L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (x.id === f.id ? { ...x, sfx: { ...cfg, fixed: { ...(cfg.fixed || {}), [cfg.fireChannel]: value } } } : x)) })) : set(main, value));
  return (
    <article className={'atmos-card' + (level > 0 ? ' on' : '')} onContextMenu={(e) => { if ((e.target as HTMLElement).closest('.hold-btn')) return; L.openMenu(e, f.name, [
      ...(main ? [0, 25, 50, 75, 100].map((pc) => ({ label: `${main} ${pc}%`, run: () => setMain(Math.round((pc / 100) * 255)) })) : []),
      'sep',
      { label: 'Run for 10 s', run: () => { L.engine.sfxHold.set(f.id, 1); setTimeout(() => L.engine.sfxHold.delete(f.id), 10000); } },
      { label: 'Stop', run: () => { L.engine.sfxHold.delete(f.id); if (main && !mainFixed) setMain(0); } },
      { label: 'Open fixture…', run: () => L.openFixture(f.id) },
    ]); }}>
      <header><Icon size={18} /><div><strong>{f.name}</strong><small>{f.fid} · {isHybrid(f) ? `${f.manufacturer} ${f.model} — light with smoke` : sfxLabels[cfg.type]} · U{f.universe + 1}.{f.address}</small></div><b className="atmos-level">{level}%</b></header>
      <HoldButton ids={[f.id]} label={`Hold for ${cfg.type === 'wind' ? 'wind' : cfg.type === 'bubble' ? 'bubbles' : cfg.type === 'haze' ? 'haze' : 'smoke'}`} />
      {main && <div className="atmos-quick" role="group" aria-label={`${main} level`}>{[0, 25, 50, 75, 100].map((pc) => <button key={pc} className={level === pc ? 'on' : ''} onClick={() => setMain(Math.round((pc / 100) * 255))}>{pc === 0 ? 'Off' : pc === 100 ? 'Full' : `${pc}%`}</button>)}</div>}
      <ChannelUses f={f} levels={v} onLevel={(name, value) => set(name, value)} />
    </article>
  );
}

/**
 * A device's channels and what each is for. Timeline channels are played on the Shows timeline (and set live here
 * for special effects); fixed channels are set once and stay — a hazer's fan, a spark machine's height.
 */
function ChannelUses({ f, levels, onLevel }: { f: Fixture; levels?: number[]; onLevel?: (name: string, value: number) => void }) {
  const L = useLumen();
  const cfg = sfxConfig(f), pyro = isFiring(cfg.type);
  const [open, setOpen] = useState(!pyro);
  const editCfg = (patch: Partial<SfxConfig>) => L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (x.id === f.id ? { ...x, sfx: { ...sfxConfig(x), ...patch } } : x)) }));
  const setUse = (i: number, u: ChanUse) => editCfg({ chanUse: { ...(cfg.chanUse || {}), [i]: u }, ...(u === 'fixed' && cfg.fixed?.[i] == null ? { fixed: { ...(cfg.fixed || {}), [i]: levels?.[i] ?? 0 } } : {}) });
  const setFixed = (i: number, value: number) => editCfg({ fixed: { ...(cfg.fixed || {}), [i]: value } });
  const hybrid = isHybrid(f);
  const [showLight, setShowLight] = useState(false);
  const uses: ChanUse[] = pyro ? ['output', 'fixed', 'safety', 'off'] : hybrid ? ['output', 'fixed', 'light', 'off'] : ['output', 'fixed', 'off'];
  const lightCount = f.channelNames.filter((_, i) => channelUse(f, i, cfg) === 'light').length;
  return (
    <div className="chan-uses">
      <button className="chan-uses-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? '▾' : '▸'} Channels <small>{f.channelNames.map((_, i) => channelUse(f, i, cfg)).filter((u) => u === 'output').length} on the timeline · {f.channelNames.map((_, i) => channelUse(f, i, cfg)).filter((u) => u === 'fixed').length} fixed</small></button>
      {open && hybrid && <p className="chan-use-note">A light with smoke built in: its {lightCount} LED channels work like any light (Control, looks, cues); the smoke is played here and on the timeline. <button className="link-btn" onClick={() => setShowLight(!showLight)}>{showLight ? 'Hide' : 'Show'} the light channels</button></p>}
      {open && f.channelNames.map((name, i) => {
        const u = channelUse(f, i, cfg);
        if (u === 'light' && !showLight) return null;
        const val = u === 'fixed' ? cfg.fixed?.[i] ?? 0 : levels?.[i] ?? 0;
        return <div className={'chan-use use-' + u} key={i}>
          <span className="chan-use-name"><b>{i + 1}</b>{name}<small>{chanAddress(f, i)}</small></span>
          <select value={u} onChange={(e) => setUse(i, e.target.value as ChanUse)} aria-label={`What ${name} is for`} title={u === 'output' ? 'Played on the timeline' : u === 'fixed' ? 'Set here and stays — the timeline never changes it' : u === 'safety' ? 'Sent automatically while armed' : 'Never sent'}>
            {uses.map((x) => <option key={x} value={x}>{chanUseLabels[x]}</option>)}
          </select>
          {u === 'fixed' && <Slider value={val / 255} onChange={(x) => setFixed(i, Math.round(x * 255))} display={`${Math.round((val / 255) * 100)}%`} />}
          {u === 'output' && !pyro && onLevel && <Slider value={val / 255} onChange={(x) => onLevel(name, Math.round(x * 255))} display={`${Math.round((val / 255) * 100)}%`} />}
          {u === 'output' && pyro && <span className="chan-use-note">Fired from the timeline or FIRE</span>}
          {u === 'safety' && <span className="chan-use-note">On while armed</span>}
        </div>;
      })}
    </div>
  );
}

/** Pyro & SFX devices in the Patch screen: addressing and how each one fires. */
export function PyroPatchSection() {
  const L = useLumen();
  const devices = L.show.fixtures.filter(isSfx);
  const edit = (id: number, patch: Partial<Fixture>) => L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  const editCfg = (f: Fixture, patch: Partial<SfxConfig>) => edit(f.id, { sfx: { ...sfxConfig(f), ...patch } });
  return (
    <section className="panel pyro-panel">
      <div className="pyro-head"><Flame size={18} /><div><h2>Pyro & special effects</h2><p>Pyro (switch packs, launchers, flame, confetti, CO₂, cold spark) only outputs when armed. Special effects (smoke, haze, fans) are set to a level.</p></div>
        <Button size="sm" onClick={() => L.go('sfx')}>Open Pyro & Special Effects</Button></div>
      {!devices.length ? <p className="muted-note pyro-empty">None patched. Try quick patch: “4 way switch pack”, “confetti launcher”, “hazer”.</p> :
        <div className="table-wrap"><table className="patch-table">
          <thead><tr><th>FID</th><th>Name</th><th>Type</th><th>Universe</th><th>Address</th><th>Fire channel</th><th>Value</th><th>Safety channel</th><th>Fires</th><th /></tr></thead>
          <tbody>{devices.map((f) => {
            const cfg = sfxConfig(f);
            const firing = isFiring(cfg.type);
            return <tr key={f.id}>
              <td><FidField id={f.id} className="cell-input fid" /></td>
              <td><input className="cell-input name" value={f.name} onChange={(e) => edit(f.id, { name: e.target.value })} /><div className="cell-sub">{f.manufacturer} {f.model}</div></td>
              <td><select className="cell-select" value={cfg.type} onChange={(e) => editCfg(f, { type: e.target.value as SfxType })}><optgroup label="Pyro — armed and fired">{pyroTypes.map((t) => <option key={t} value={t}>{sfxLabels[t]}</option>)}</optgroup><optgroup label="Special effects — set to a level">{atmosTypes.map((t) => <option key={t} value={t}>{sfxLabels[t]}</option>)}</optgroup></select></td>
              <td><select className="cell-select" value={f.universe} onChange={(e) => edit(f.id, { universe: Number(e.target.value) })}>{L.show.universes.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></td>
              <td><input className="cell-input addr" type="number" min={1} max={512} value={f.address} onChange={(e) => edit(f.id, { address: Number(e.target.value) })} /></td>
              {firing ? <>
                <td><select className="cell-select" value={cfg.fireChannel} onChange={(e) => editCfg(f, { fireChannel: Number(e.target.value) })}>{f.channelNames.map((n, i) => <option key={i} value={i}>{i + 1}. {n}</option>)}</select></td>
                <td><input className="cell-input addr" type="number" min={1} max={255} value={cfg.fireValue} onChange={(e) => editCfg(f, { fireValue: Math.max(1, Math.min(255, Number(e.target.value))) })} /></td>
                <td><select className="cell-select" value={cfg.safetyChannel ?? -1} onChange={(e) => editCfg(f, { safetyChannel: Number(e.target.value) < 0 ? null : Number(e.target.value) })}><option value={-1}>None</option>{f.channelNames.map((n, i) => <option key={i} value={i}>{i + 1}. {n}</option>)}</select></td>
                <td><div className="fire-mode"><select className="cell-select" value={cfg.mode} onChange={(e) => editCfg(f, { mode: e.target.value as 'hold' | 'pulse' })}><option value="hold">While held</option><option value="pulse">Pulse</option></select>{cfg.mode === 'pulse' && <input className="cell-input addr" type="number" min={50} max={5000} step={50} value={cfg.pulseMs} onChange={(e) => editCfg(f, { pulseMs: Number(e.target.value) })} aria-label="Pulse length in ms" />}</div></td>
              </> : <td colSpan={4}><span className="cell-text">Special effect — set its level on the Pyro & Special Effects screen</span></td>}
              <td><button className="delete-button" aria-label={`Remove ${f.name}`} onClick={() => L.setShow((s) => ({ ...s, fixtures: s.fixtures.filter((x) => x.id !== f.id) }))}>×</button></td>
            </tr>;
          })}</tbody>
        </table></div>}
    </section>
  );
}

/** Runs special effects at full only while held — let go and they stop. Never latches. */
export function HoldButton({ ids, label, compact }: { ids: number[]; label: string; compact?: boolean }) {
  const L = useLumen();
  const [on, setOn] = useState(false);
  const start = (e?: React.PointerEvent) => { if (e && e.button !== 0) return; if (e) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); ids.forEach((id) => L.engine.sfxHold.set(id, 1)); setOn(true); };
  const stop = () => { ids.forEach((id) => L.engine.sfxHold.delete(id)); setOn(false); };
  useEffect(() => () => { ids.forEach((id) => L.engine.sfxHold.delete(id)); }, [ids.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  // Right-click: run it for a while (or at a level) without holding the button.
  const timed = (secs: number, level = 1) => { ids.forEach((id) => L.engine.sfxHold.set(id, level)); setOn(true); setTimeout(() => { ids.forEach((id) => L.engine.sfxHold.delete(id)); setOn(false); }, secs * 1000); L.notify(`${label} for ${secs} s`); };
  const menu = (e: React.MouseEvent) => L.openMenu(e, label, [
    { label: 'Run for 5 s', run: () => timed(5) }, { label: 'Run for 10 s', run: () => timed(10) }, { label: 'Run for 30 s', run: () => timed(30) },
    { label: 'Half level for 10 s', run: () => timed(10, 0.5) },
    'sep',
    { label: 'Stop', run: stop },
    { label: 'Open Pyro & SFX', run: () => L.go('sfx') },
  ]);
  return <button className={'hold-btn' + (on ? ' on' : '') + (compact ? ' compact' : '')} onContextMenu={menu} onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
    onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); start(); } }} onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); stop(); } }} onBlur={stop}
    title="Runs while held — let go to stop">{on ? 'ON' : label}</button>;
}

/** Control: hold buttons for every special effect (and every group of them). */
export function SfxHolds() {
  const L = useLumen();
  const fx = L.show.fixtures.filter((f) => isSfx(f) && !isFiring(sfxConfig(f).type));
  if (!fx.length) return null;
  const ids = new Set(fx.map((f) => f.id));
  const groups = L.show.groups.filter((g) => g.fixtureIds.length > 1 && g.fixtureIds.every((id) => ids.has(id)));
  return (
    <div className="sfx-holds">
      <div className="looks-head"><strong>Smoke & FX</strong><small>hold</small></div>
      <div className="sfx-hold-list">
        {groups.map((g) => <HoldButton key={'g' + g.id} ids={g.fixtureIds} label={g.name} compact />)}
        {fx.map((f) => <HoldButton key={f.id} ids={[f.id]} label={f.name} compact />)}
      </div>
    </div>
  );
}
