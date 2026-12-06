'use client';
import { Check, Pencil, Plus, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { useLumen } from './context';
import { applyPalette, paletteKinds, recordPalette } from './palettes';
import { rgbToHex } from './roles';
import type { Fixture, Palette, PaletteKind, Vec3 } from './types';

/**
 * Palette buttons for one attribute. Tap to apply to the selection; the fixtures stay linked, so when you
 * update a palette every look and cue that used it changes too.
 */
export default function PaletteBar({ kind, fixtures, target }: { kind: PaletteKind; fixtures: Fixture[]; target?: () => Vec3 | null }) {
  const L = useLumen();
  const [editing, setEditing] = useState(false);
  const palettes = (L.show.palettes || []).filter((p) => p.kind === kind);
  const linked = (p: Palette) => fixtures.length > 0 && fixtures.every((f) => L.prog.refs?.[f.id]?.[kind] === p.id);

  const apply = (p: Palette) => {
    const r = applyPalette(L.show, L.prog, fixtures, p);
    L.fadeProg(() => r.prog);
    if (r.show !== L.show) L.setShow(() => r.show);
  };
  const save = () => {
    const n = palettes.length + 1;
    const p = recordPalette(kind, `${paletteKinds[kind]} ${n}`, L.show, L.prog, fixtures, target?.() ?? null);
    const r = applyPalette(L.show, L.prog, fixtures, p);
    L.setShow(() => ({ ...r.show, palettes: [...(r.show.palettes || []), p] }));
    L.setProg(() => r.prog);
    L.notify(`${p.name} saved — rename it with the pencil`);
  };
  const update = (old: Palette) => {
    const p = { ...recordPalette(kind, old.name, L.show, L.prog, fixtures, target?.() ?? null, old.id), pantilt: kind === 'position' ? { ...(old.pantilt || {}), ...recordPalette(kind, old.name, L.show, L.prog, fixtures, null).pantilt } : undefined };
    if (kind !== 'position') delete p.pantilt;
    // Everything on stage linked to this palette follows straight away; looks and cues follow when played.
    const linkedFx = L.show.fixtures.filter((f) => L.prog.refs?.[f.id]?.[kind] === old.id);
    const r = applyPalette(L.show, L.prog, linkedFx, p);
    L.setShow(() => ({ ...r.show, palettes: (r.show.palettes || []).map((x) => (x.id === old.id ? p : x)) }));
    L.setProg(() => r.prog);
    L.notify(`${p.name} updated — looks and cues using it follow`);
  };

  const palMenu = (e: React.MouseEvent, p: Palette) => L.openMenu(e, p.name, [
    { label: `Apply to the ${fixtures.length} selected`, disabled: !fixtures.length, run: () => apply(p) },
    { label: 'Update with the current values', hint: 'Looks and cues using it follow', disabled: !fixtures.length, run: () => update(p) },
    'sep',
    { label: 'Rename…', run: () => { const n = window.prompt('Palette name', p.name); if (n?.trim()) L.setShow((s) => ({ ...s, palettes: (s.palettes || []).map((x) => (x.id === p.id ? { ...x, name: n.trim() } : x)) })); } },
    { label: 'Duplicate', run: () => L.setShow((s) => ({ ...s, palettes: [...(s.palettes || []), { ...JSON.parse(JSON.stringify(p)) as Palette, id: Date.now(), name: `${p.name} (copy)` }] })) },
    { label: `Delete ${p.name}`, danger: true, run: () => { if (window.confirm(`Delete the palette “${p.name}”? Looks and cues keep their values.`)) L.setShow((s) => ({ ...s, palettes: (s.palettes || []).filter((x) => x.id !== p.id) })); } },
  ]);
  return (
    <div className="palette-bar">
      {palettes.map((p) => editing ? (
        <span className="pal-edit" key={p.id}>
          <input value={p.name} aria-label="Palette name" onChange={(e) => L.setShow((s) => ({ ...s, palettes: (s.palettes || []).map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)) }))} />
          <button title="Replace with the selection's current state" onClick={() => update(p)} disabled={!fixtures.length}><RefreshCw size={11} /></button>
          <button title="Delete palette" onClick={() => L.setShow((s) => ({ ...s, palettes: (s.palettes || []).filter((x) => x.id !== p.id) }))}><X size={11} /></button>
        </span>
      ) : (
        <button key={p.id} className={'pal-chip' + (linked(p) ? ' linked' : '')} onClick={() => apply(p)} onContextMenu={(e) => palMenu(e, p)} title={`${p.name}${linked(p) ? ' (linked)' : ''}`}>
          {kind === 'color' && p.rgb && <i style={{ background: rgbToHex(p.rgb) }} />}
          {p.name}
        </button>
      ))}
      {!editing && <button className="pal-chip add" onClick={save} disabled={!fixtures.length} title={`Save the selection's ${paletteKinds[kind].toLowerCase()} as a palette`}><Plus size={11} />Save</button>}
      {palettes.length > 0 && <button className="pal-chip tool" onClick={() => setEditing(!editing)} title={editing ? 'Done' : 'Rename, update or delete'}>{editing ? <Check size={11} /> : <Pencil size={11} />}</button>}
    </div>
  );
}
