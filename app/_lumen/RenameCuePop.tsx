'use client';
import { useEffect, useRef, useState } from 'react';
import { useLumen } from './context';
import { Button, Modal } from './ui';

/** Rename a cue (right-click it on a timeline › Rename…). Enter saves, Esc leaves it as it was. */
export default function RenameCuePop({ cueId, onClose }: { cueId: number; onClose: () => void }) {
  const L = useLumen();
  const cue = L.cues.list.find((c) => c.id === cueId);
  const [name, setName] = useState(cue?.name || '');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = window.setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 0); return () => window.clearTimeout(t); }, []);
  if (!cue) return null;
  const save = () => { L.setShow((s) => ({ ...s, cues: (s.cues || []).map((c) => (c.id === cueId ? { ...c, name: name.trim() } : c)) })); onClose(); };
  return (
    <Modal title={`Rename Q${cue.number}`} eyebrow="CUE" onClose={onClose} className="rec-pop">
      <div className="rec-pop-body"><label className="rec-pop-name">Name<input ref={ref} value={name} placeholder={`Q${cue.number}`} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); save(); } }} /></label></div>
      <div className="dialog-actions"><span>Enter saves · Esc leaves it</span><Button onClick={save}>Save</Button></div>
    </Modal>
  );
}
