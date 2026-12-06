'use client';
import { ArrowRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { findTrack } from './acts';
import { useLumen } from './context';
import { applyRenumber, renumberPlan, type RenumberMode } from './cueNumbers';
import { Button, Modal } from './ui';

const MODES: { id: RenumberMode; name: string; text: string }[] = [
  { id: 'lines', name: 'Match the line numbers', text: 'Each cue gets the number of its line in the running order — the cue on line 14 becomes Q14.' },
  { id: 'pieces', name: '1, 2, 3 in each piece', text: 'Every piece starts again at Q1 and counts up, one at a time.' },
  { id: 'clashes', name: 'Only fix the clashes', text: 'Cues that share a number (or have a point number) get the next whole number. Cues after them move up only when they have to; everything else stays as it is.' },
];
const KEY = 'kinelight-renumber-mode';

/**
 * Renumber cues: choose how, see every number that would change, then do it. The order the cues run in never changes —
 * only their numbers — and Undo puts the old numbers back.
 */
export default function RenumberPop({ trackId, onClose }: { /** Opened from a piece (null = the cues not in a piece); leave out for the whole show. */ trackId?: number | null; onClose: () => void }) {
  const L = useLumen();
  const [mode, setModeState] = useState<RenumberMode>(() => { try { const v = localStorage.getItem(KEY); return v === 'pieces' || v === 'clashes' ? v : 'lines'; } catch { return 'lines'; } });
  const setMode = (m: RenumberMode) => { setModeState(m); try { localStorage.setItem(KEY, m); } catch { /* ignore */ } };
  const [whole, setWhole] = useState(trackId === undefined);
  const scope = whole ? undefined : trackId;
  const counts = useMemo(() => Object.fromEntries(MODES.map((m) => [m.id, renumberPlan(L.show, m.id, scope).length])) as Record<RenumberMode, number>, [L.show, scope]);
  const plan = useMemo(() => renumberPlan(L.show, mode, scope), [L.show, mode, scope]);
  const pieceName = trackId == null ? 'Not in a piece' : findTrack(L.show, trackId)?.name || 'This piece';
  const nameOf = (id: number | null) => (id == null ? 'Not in a piece' : findTrack(L.show, id)?.name || 'Piece');
  const go = () => {
    if (!plan.length) { onClose(); return; }
    L.setShow((s) => applyRenumber(s, renumberPlan(s, mode, scope)));
    L.notify(`${plan.length} cue${plan.length === 1 ? '' : 's'} renumbered — the running order is the same. Undo puts the old numbers back`);
    onClose();
  };
  return (
    <Modal title="Renumber cues" eyebrow="CUES" onClose={onClose} className="renum-pop">
      <div className="renum-body">
        {trackId !== undefined && <div className="mode-switch renum-scope" role="group" aria-label="Which cues"><button className={!whole ? 'on' : ''} onClick={() => setWhole(false)}>{pieceName}</button><button className={whole ? 'on' : ''} onClick={() => setWhole(true)}>Whole show</button></div>}
        <div className="renum-modes" role="radiogroup" aria-label="How to renumber">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} className={'renum-mode' + (mode === m.id ? ' on' : '')} onClick={() => setMode(m.id)}>
              <i aria-hidden="true" /><span><b>{m.name}</b><small>{m.text}</small></span><em>{counts[m.id] ? `${counts[m.id]} change${counts[m.id] === 1 ? '' : 's'}` : 'no change'}</em>
            </button>
          ))}
        </div>
        {plan.length ? <div className="renum-list" aria-label="What changes">
          {plan.slice(0, 400).map((p) => <div key={p.id} className="renum-row"><span>{whole ? `${nameOf(p.trackId)}${p.name ? ' · ' + p.name : ''}` : p.name || 'Cue'}</span><b>Q{p.from}</b><ArrowRight size={12} /><b className="to">Q{p.to}</b></div>)}
          {plan.length > 400 && <p className="muted-note">…and {plan.length - 400} more</p>}
        </div> : <p className="muted-note renum-none">Nothing to change — {mode === 'clashes' ? 'every cue already has its own whole number.' : 'the cues are already numbered this way.'}</p>}
      </div>
      <div className="dialog-actions"><span>The order the cues run in stays the same · Undo puts the numbers back</span><Button onClick={go} disabled={!plan.length}>{plan.length ? `Renumber ${plan.length} cue${plan.length === 1 ? '' : 's'}` : 'Renumber'}</Button></div>
    </Modal>
  );
}
