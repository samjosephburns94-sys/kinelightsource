'use client';
import { Play } from 'lucide-react';
import type { Look, ShowState } from './types';

/** The colours down a group look's edge: one stripe per group it covers (faded where it only took some lights). */
export function lookStripes(show: ShowState, l: Look): { color: string; part: boolean; name: string }[] {
  const g = (id: number, part: boolean) => { const x = show.groups.find((y) => y.id === id); return x ? [{ color: x.color, part, name: x.name }] : []; };
  return [...(l.groupIds || []).flatMap((id) => g(id, false)), ...(l.partialGroupIds || []).flatMap((id) => g(id, true))];
}

/** A look button: name, fade, and for a group look its group colours and names. */
export function LookTile({ show, look, onFire, num, onMenu }: { show: ShowState; look: Look; onFire: () => void; num?: number; onMenu?: (e: React.MouseEvent) => void }) {
  const stripes = look.scope === 'groups' ? lookStripes(show, look) : [];
  const groupNames = stripes.map((s) => s.name + (s.part ? ' (some)' : '')).join(' + ');
  return (
    <button className={'look-tile' + (look.scope === 'groups' ? ' group' : '')} style={{ '--g': stripes[0]?.color || look.color } as React.CSSProperties} onClick={onFire} onContextMenu={onMenu} title={`Fire ${look.name}${groupNames ? ` — ${groupNames}` : ''}`}>
      {stripes.length > 0 && <i className="lt-stripes">{stripes.map((s, k) => <b key={k} style={{ background: s.color, opacity: s.part ? 0.4 : 1 }} />)}</i>}
      {num != null && <kbd>{num}</kbd>}
      <Play size={13} />
      <span>{look.name}</span>
      <small>{look.scope === 'groups' ? (groupNames || `${look.fixtureIds.length} lights`) : 'Whole stage'} · {look.fade ? `${look.fade}s` : 'snap'}</small>
    </button>
  );
}
