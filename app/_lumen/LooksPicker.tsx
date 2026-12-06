'use client';
import { RefreshCw, Save, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLumen } from './context';
import { isGroupLook } from './looks';
import { LookTile } from './LookTile';
import { lookMenu } from './menus';

/**
 * L opens this: the show's looks in two lists, stage looks and group looks. Tap one (or press its number) to fire it.
 * R records a new look: name it, choose the whole stage or just the selected groups, Enter saves and closes.
 * L or Esc closes.
 */
export default function LooksPicker({ onClose, startNaming = false }: { onClose: () => void; startNaming?: boolean }) {
  const L = useLumen();
  const sel = L.selectedFixtures;
  const all = L.show.looks.filter((l) => l.showId === L.show.activeShow);
  const stage = all.filter((l) => !isGroupLook(L.show, l));
  // Group looks for the selected lights first.
  const selIds = new Set(sel.map((f) => f.id));
  const groups = all.filter((l) => isGroupLook(L.show, l)).sort((a, b) => Number(b.fixtureIds.some((id) => selIds.has(id))) - Number(a.fixtureIds.some((id) => selIds.has(id))));
  const ordered = [...stage, ...groups];
  // Update mode (U): tapping a look (or its number) puts the current lights into it instead of firing it.
  const [updating, setUpdating] = useState(false);
  const fire = (id: number) => { if (updating) L.updateLook(id); else L.fireLook(id); onClose(); };
  const [naming, setNaming] = useState<string | null>(startNaming ? `Look ${all.length + 1}` : null);
  const [kind, setKind] = useState<'stage' | 'groups'>(sel.length ? 'groups' : 'stage');
  const nameRef = useRef<HTMLInputElement>(null);
  const record = () => { setNaming(`Look ${all.length + 1}`); setKind(sel.length ? 'groups' : 'stage'); };
  const save = () => { L.recordLook((naming || '').trim() || undefined, kind); onClose(); };
  useEffect(() => { if (naming != null) { nameRef.current?.focus(); nameRef.current?.select(); } }, [naming != null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Naming the new look: Enter saves, Esc goes back to the list; every other key types.
      if (naming != null) {
        if (e.key === 'Enter') { e.preventDefault(); save(); }
        else if (e.key === 'Escape') { e.preventDefault(); if (startNaming) onClose(); else setNaming(null); }
        e.stopImmediatePropagation();
        return;
      }
      const k = e.key.toLowerCase();
      let used = true;
      if (k === 'escape' && updating) setUpdating(false);
      else if (k === 'escape' || k === 'l') onClose();
      else if (k === 'u') setUpdating((u) => !u);
      else if (k === 'r') record();
      else if (/^Digit[1-9]$/.test(e.code) && ordered[Number(e.code.slice(5)) - 1]) fire(ordered[Number(e.code.slice(5)) - 1].id);
      else if (e.code === 'Digit0' && ordered[9]) fire(ordered[9].id);
      else used = false;
      // Keep the keys to this window while it's open (nothing else fires behind it).
      e.stopImmediatePropagation(); if (used) e.preventDefault();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  const groupNames = [...new Set(sel.flatMap((f) => L.show.groups.filter((g) => g.fixtureIds.includes(f.id)).map((g) => g.name)))];
  const section = (title: string, list: typeof all, offset: number) => list.length > 0 && (
    <div className="lp-section">
      <h4>{title}</h4>
      <div className="lp-grid">{list.map((l, i) => <LookTile key={l.id} show={L.show} look={l} onFire={() => fire(l.id)} onMenu={(e) => L.openMenu(e, l.name, lookMenu(L, l))} num={offset + i < 10 ? (offset + i === 9 ? 0 : offset + i + 1) : undefined} />)}</div>
    </div>
  );
  return createPortal(
    <div className="modal-backdrop looks-backdrop" onClick={onClose}>
      <div className={'modal looks-picker' + (updating ? ' updating' : '')} role="dialog" aria-label="Looks" onClick={(e) => e.stopPropagation()}>
        <div className="lp-head">
          <strong>Looks</strong>
          <small>{updating ? <>Updating — tap the look (or press its number) to put the lights as they are now into it · <kbd>U</kbd> or <kbd>Esc</kbd> stops</> : <>Tap one or press its number · <kbd>R</kbd> records a new look · <kbd>U</kbd> updates one · <kbd>Esc</kbd> closes</>}</small>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        {naming == null ? <div className="lp-body">
          {section('Stage looks', stage, 0)}
          {section('Group looks', groups, stage.length)}
          {!all.length && <p className="muted-note">No looks yet. Set the lights how you like, then press R.</p>}
          <div className="lp-foot">
            <button className="lp-rec-wide" onClick={record}><Save size={15} />Record a look <kbd>R</kbd></button>
            {all.length > 0 && <button className={'lp-rec-wide lp-upd' + (updating ? ' on' : '')} aria-pressed={updating} onClick={() => setUpdating((u) => !u)}><RefreshCw size={15} />{updating ? 'Pick the look to update' : 'Update a look'} <kbd>U</kbd></button>}
          </div>
        </div> : <form className="lp-name" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label>Name<input ref={nameRef} value={naming} onChange={(e) => setNaming(e.target.value)} aria-label="Look name" /></label>
          <div className="lp-kind" role="radiogroup" aria-label="What to record">
            <button type="button" role="radio" aria-checked={kind === 'stage'} className={kind === 'stage' ? 'on' : ''} onClick={() => setKind('stage')}><b>Whole stage</b><small>Every light · goes in Stage looks</small></button>
            <button type="button" role="radio" aria-checked={kind === 'groups'} className={kind === 'groups' ? 'on' : ''} disabled={!sel.length} onClick={() => setKind('groups')}><b>Selected groups</b><small>{sel.length ? `${sel.length} light${sel.length > 1 ? 's' : ''}${groupNames.length ? ` · ${groupNames.slice(0, 3).join(', ')}${groupNames.length > 3 ? '…' : ''}` : ''} · only these when fired` : 'Select some lights first'}</small></button>
          </div>
          <div className="lp-actions"><button type="submit" className="lp-save"><Save size={14} />Record</button><button type="button" className="lp-cancel" onClick={() => (startNaming ? onClose() : setNaming(null))}>Cancel</button><small>Enter records</small></div>
        </form>}
      </div>
    </div>,
    document.body,
  );
}
