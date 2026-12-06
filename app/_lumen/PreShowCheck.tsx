'use client';
import { AlertTriangle, Check, ClipboardCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLumen } from './context';
import { tracker } from './tracking';
import { Button, Modal } from './ui';

type Item = { label: string; state: 'ok' | 'warn' | 'bad'; detail: string; fix?: { label: string; go: () => void } };

/** Everything worth checking before doors: output, nodes, other consoles, pyro, masters, tracking, backups. */
export function useChecks(): Item[] {
  const L = useLumen();
  const [cloud, setCloud] = useState<{ current: string; last: { ok: boolean; at: string } | null } | null>(null);
  useEffect(() => { fetch(`${L.bridgeBase()}/cloud`).then((r) => r.json()).then((r) => { const d = r as { current?: string } | null; setCloud(d && typeof d.current === 'string' ? (d as { current: string; last: { ok: boolean; at: string } | null }) : null); }).catch(() => setCloud(null)); L.refreshStatus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const st = L.status, nodes = (st?.settings.nodes || []).filter((n) => n.enabled !== false);
  const pings = st?.nodePings || {};
  const deaf = nodes.filter((n) => n.send === 'unicast' && n.ip && pings[n.id] && !pings[n.id]!.reachable);
  const others = st?.others || [];
  const armed = L.sfx.armed;
  const followers = (L.show.tracking?.spots || []).filter((s) => s.enabled && (s.mode === 'person' || s.mode === 'group' || s.mode === 'auto')).length;
  const unsent = L.show.universes.filter((u) => u.enabled && !nodes.some((n) => n.all || n.universes.includes(u.output)));
  return [
    { label: 'Lights connected', state: L.outputOnline && !L.engine.blocked ? 'ok' : 'bad', detail: !L.outputOnline ? 'The bridge isn\'t running — restart Kinelight' : L.engine.blocked ? 'Another Kinelight window is sending — use this one or close the other' : `Sending to ${nodes.length || 1} node${nodes.length === 1 ? '' : 's'}`, fix: !L.outputOnline || L.engine.blocked ? { label: 'Open Output', go: () => L.go('network') } : undefined },
    { label: 'Nodes answering', state: deaf.length ? 'warn' : 'ok', detail: deaf.length ? `Not answering: ${deaf.map((n) => `${n.name} (${n.ip})`).join(', ')}` : nodes.some((n) => n.send === 'unicast' && n.ip) ? 'Every node with an IP answered' : 'Broadcast / multicast — nothing to ping', fix: deaf.length ? { label: 'Check nodes', go: () => L.go('network') } : undefined },
    { label: 'Universes going somewhere', state: unsent.length ? 'warn' : 'ok', detail: unsent.length ? `Not sent to any node: ${unsent.map((u) => u.name).join(', ')}` : `All ${L.show.universes.length} universes have a node`, fix: unsent.length ? { label: 'Fixtures', go: () => L.go('patch') } : undefined },
    { label: 'No other console on our universes', state: others.length ? 'bad' : 'ok', detail: others.length ? `${others.length} universe${others.length === 1 ? '' : 's'} also coming from ${[...new Set(others.map((o) => o.name || o.ip))].join(', ')} — lights will flash` : 'Nothing else is sending them' },
    { label: 'Pyro disarmed', state: armed ? 'bad' : 'ok', detail: armed ? 'Pyro is ARMED' : 'Safe', fix: armed ? { label: 'Pyro', go: () => L.go('sfx') } : undefined },
    { label: 'Blackout off, master up', state: L.blackout || L.show.grandMaster < 0.95 ? 'warn' : 'ok', detail: L.blackout ? 'Blackout is ON' : L.show.grandMaster < 0.95 ? `Master at ${Math.round(L.show.grandMaster * 100)}%` : 'Master at full' },
    { label: 'Cues ready', state: L.cues.list.length ? 'ok' : 'warn', detail: L.cues.list.length ? `${L.cues.list.length} cues · ${L.cues.current ? 'a cue is live' : 'ready for the first GO'}` : 'No cues recorded yet', fix: !L.cues.list.length ? { label: 'Shows', go: () => L.go('cues') } : undefined },
    { label: 'Tracking', state: followers && !tracker.running ? 'warn' : 'ok', detail: followers ? (tracker.running ? 'Camera running — lights can follow dancers' : `${followers} light${followers === 1 ? '' : 's'} set to follow, but the camera is off`) : 'Not used in this show', fix: followers && !tracker.running ? { label: 'Tracking', go: () => L.go('tracking') } : undefined },
    { label: 'Cloud backup', state: cloud?.current ? (cloud.last?.ok === false ? 'bad' : 'ok') : 'warn', detail: !cloud ? 'Bridge offline' : !cloud.current ? 'Not set up — pick Google Drive under Settings › Backups' : cloud.last ? (cloud.last.ok ? `Last copied ${new Date(cloud.last.at).toLocaleTimeString()}` : 'Last copy failed') : 'Set up — copies on the next change', fix: !cloud?.current ? { label: 'Backups', go: () => L.go('settings') } : undefined },
  ];
}

export function PreShowCheck({ onClose }: { onClose: () => void }) {
  const items = useChecks();
  const bad = items.filter((i) => i.state === 'bad').length, warn = items.filter((i) => i.state === 'warn').length;
  return (
    <Modal title="Pre-show check" eyebrow={bad ? `${bad} problem${bad === 1 ? '' : 's'}` : warn ? `${warn} to look at` : 'All good'} onClose={onClose}>
      <div className="detail-body preshow">
        {items.map((i) => <div key={i.label} className={'ps-row ' + i.state}>
          <span className="ps-icon">{i.state === 'ok' ? <Check size={15} /> : i.state === 'warn' ? <AlertTriangle size={15} /> : <X size={15} />}</span>
          <div><strong>{i.label}</strong><small>{i.detail}</small></div>
          {i.fix && <Button size="sm" variant="outline" onClick={() => { i.fix!.go(); onClose(); }}>{i.fix.label}</Button>}
        </div>)}
      </div>
    </Modal>
  );
}

export function PreShowButton() {
  const [open, setOpen] = useState(false);
  return <><Button variant="outline" onClick={() => setOpen(true)} title="Check output, nodes, pyro, tracking and backups before doors"><ClipboardCheck size={15} />Pre-show check</Button>{open && <PreShowCheck onClose={() => setOpen(false)} />}</>;
}
