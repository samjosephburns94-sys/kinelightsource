'use client';
import { History, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Cue } from './types';
import { useLumen } from './context';
import { compareStates, restoreVersion, trackedState } from './cueTrack';

const when = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });

/** A cue's earlier versions (every Update keeps the one before), what each changed, and how it differs from the cue before. */
export default function CueHistory({ cue, list, onClose }: { cue: Cue; list: Cue[]; onClose: () => void }) {
  const L = useLumen();
  const tracking = L.show.cueMode === 'tracking';
  const idx = list.findIndex((c) => c.id === cue.id);
  const prev = idx > 0 ? list[idx - 1] : null;
  // In tracking mode a cue is only what it changed, so compare what's actually on stage at each cue.
  const stateOf = (i: number, c: Cue) => (tracking ? trackedState(list, i) : { levels: c.levels, vdim: c.vdim || {} });
  const [tab, setTab] = useState<'versions' | 'prev'>(cue.history?.length ? 'versions' : 'prev');
  const versions = [...(cue.history || [])].sort((a, b) => b.at - a.at);
  const vsPrev = prev ? compareStates(L.show, stateOf(idx - 1, prev), stateOf(idx, cue)) : [];
  const restore = (at: number) => {
    L.setShow((s) => ({ ...s, cues: (s.cues || []).map((c) => (c.id === cue.id ? restoreVersion(c, at) : c)) }));
    L.notify(`Cue ${cue.number} put back to ${when(at)} — the version you had is kept in its History`);
    onClose();
  };
  return createPortal(
    <div className="modal-backdrop looks-backdrop" onClick={onClose}>
      <div className="modal cue-history" role="dialog" aria-label={`History of cue ${cue.number}`} onClick={(e) => e.stopPropagation()}>
        <div className="lp-head">
          <strong><History size={15} /> Cue {cue.number}{cue.name ? ` · ${cue.name}` : ''}</strong>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="ch-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'versions'} className={tab === 'versions' ? 'on' : ''} onClick={() => setTab('versions')}>Earlier versions ({versions.length})</button>
          <button role="tab" aria-selected={tab === 'prev'} className={tab === 'prev' ? 'on' : ''} onClick={() => setTab('prev')} disabled={!prev}>Compare with cue {prev?.number ?? '—'}</button>
        </div>
        <div className="ch-body">
          {tab === 'versions' && (versions.length ? versions.map((v) => (
            <details key={v.at} className="ch-version">
              <summary><span>{when(v.at)}</span><small>{v.fixtureIds.length} light{v.fixtureIds.length === 1 ? '' : 's'}</small><button className="live-button" onClick={(e) => { e.preventDefault(); restore(v.at); }}><RotateCcw size={13} />Put back</button></summary>
              <p className="ch-label">What&rsquo;s different now:</p>
              <Diff rows={compareStates(L.show, v, cue)} />
            </details>
          )) : <p className="muted-note">No earlier versions yet. Each time you Update this cue (⇧Q, or Update on its row) the version before is kept here — the last 12.</p>)}
          {tab === 'prev' && prev && <>
            <p className="ch-label">What cue {cue.number} changes from cue {prev.number}{tracking ? ' (tracking: what’s on stage at each)' : ''}:</p>
            <Diff rows={vsPrev} />
          </>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Diff({ rows }: { rows: ReturnType<typeof compareStates> }) {
  return rows.length
    ? <ul className="ch-diff">{rows.map(({ f, attrs }) => <li key={f.id}><b>{f.fid}</b><span>{f.name}</span><small>{attrs.join(' · ')}</small></li>)}</ul>
    : <p className="muted-note">No differences.</p>;
}
