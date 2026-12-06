'use client';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLumen, type ViewKey } from './context';
import { release } from './prog';

type Item = { id: string; label: string; hint: string; section: string; run: () => void };

export default function CommandPalette({ onClose, pages }: { onClose: () => void; pages: [ViewKey, string][] }) {
  const L = useLumen();
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    for (const [key, label] of pages) list.push({ id: 'p' + key, label, hint: 'Go to page', section: 'Pages', run: () => L.go(key) });
    list.push(
      { id: 'a-blackout', label: L.blackout ? 'Blackout off' : 'Blackout', hint: 'B', section: 'Actions', run: () => L.setBlackout(!L.blackout) },
      { id: 'a-clear', label: 'Clear selection', hint: 'Esc', section: 'Actions', run: () => L.select([], 'replace') },
      { id: 'a-all', label: 'Select everything on stage', hint: '⌘A', section: 'Actions', run: () => { L.select(L.show.fixtures.filter((f) => f.position).map((f) => f.id)); L.go('control'); } },
      { id: 'a-release', label: 'Release all to home', hint: 'Programmer', section: 'Actions', run: () => { L.setProg((p) => release(p, L.show.fixtures)); L.notify('Everything released to home'); } },
      { id: 'a-keys', label: 'Keyboard shortcuts', hint: '?', section: 'Actions', run: () => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' })), 50) },
      { id: 'a-fx', label: 'Stop all effects', hint: 'Effects', section: 'Actions', run: () => L.setEffects(() => []) },
      { id: 'a-profile', label: 'Create a fixture profile', hint: 'Library', section: 'Actions', run: () => L.openProfileBuilder(null) },
      { id: 'a-3d', label: L.stageMode === 'plan' ? 'Switch stage to 3D' : 'Switch stage to plan', hint: 'Stage', section: 'Actions', run: () => L.setStageMode(L.stageMode === 'plan' ? '3d' : 'plan') },
    );
    L.show.groups.forEach((g, i) => list.push({ id: 'g' + g.id, label: g.name, hint: `${g.fixtureIds.length} fixtures${i < 9 ? ` · ${i + 1}` : ''}`, section: 'Groups', run: () => { L.select(g.fixtureIds); L.go('control'); } }));
    L.show.looks.filter((l) => l.showId === L.show.activeShow).forEach((l) => list.push({ id: 'l' + l.id, label: `Fire ${l.name}`, hint: l.fade ? `${l.fade}s` : 'snap', section: 'Looks', run: () => L.fireLook(l.id) }));
    L.show.fixtures.forEach((f) => list.push({ id: 'f' + f.id, label: `${f.fid} · ${f.name}`, hint: `${f.model} · U${f.universe + 1}.${f.address}`, section: 'Fixtures', run: () => { L.select([f.id]); L.go('control'); } }));
    return list;
  }, [L, pages]);
  const shown = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((i) => terms.every((t) => `${i.label} ${i.hint} ${i.section}`.toLowerCase().includes(t))).slice(0, 40);
  }, [items, q]);
  const run = (i?: Item) => { if (!i) return; onClose(); i.run(); };
  let lastSection = '';
  return (
    <div className="dialog-backdrop palette-backdrop" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input"><Search size={17} /><input autoFocus value={q} placeholder="Jump to a page, group, look or fixture…" onChange={(e) => { setQ(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(shown.length - 1, i + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
            if (e.key === 'Enter') run(shown[index]);
            if (e.key === 'Escape') onClose();
          }} /><kbd>esc</kbd></div>
        <div className="palette-list">
          {shown.map((item, i) => {
            const head = item.section !== lastSection ? (lastSection = item.section) : null;
            return <div key={item.id}>{head && <p className="palette-section">{head}</p>}<button className={i === index ? 'active' : ''} onMouseEnter={() => setIndex(i)} onClick={() => run(item)}><span>{item.label}</span><small>{item.hint}</small></button></div>;
          })}
          {!shown.length && <p className="palette-empty">Nothing matches “{q}”.</p>}
        </div>
      </div>
    </div>
  );
}
