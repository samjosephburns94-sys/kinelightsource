'use client';
import { useEffect, useRef, useState } from 'react';
import { Modal, Button } from './ui';

/**
 * After Record cue: type its name, fade (in) and fade out. Enter saves, closes the pop-up and turns record mode off.
 * Esc closes it and keeps the defaults. An empty fade out means it uses the same time as the fade.
 */
export default function RecordCuePop({ number, fade, fadeOut, onSave, onClose }: { number: number; fade: number; fadeOut?: number; onSave: (p: { name: string; fade: number; fadeOut?: number }) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [f, setF] = useState(String(fade));
  const [fo, setFo] = useState(fadeOut != null ? String(fadeOut) : '');
  const nameRef = useRef<HTMLInputElement>(null);
  // Focus after the key that recorded the cue (Q) has finished, so it isn't typed into the name.
  useEffect(() => { const t = window.setTimeout(() => nameRef.current?.focus(), 0); return () => window.clearTimeout(t); }, []);
  const num = (v: string) => { const n = Number(v); return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined; };
  const save = () => { onSave({ name: name.trim(), fade: num(f) ?? fade, fadeOut: num(fo) }); onClose(); };
  const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); save(); } };
  return (
    <Modal title={`Q${number} recorded`} eyebrow="NEW CUE" onClose={onClose} className="rec-pop">
      <div className="rec-pop-body">
        <label className="rec-pop-name">Name<input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={key} placeholder={`Q${number}`} /></label>
        <label>Fade in (s)<input type="number" min={0} step={0.5} value={f} onChange={(e) => setF(e.target.value)} onKeyDown={key} onFocus={(e) => e.currentTarget.select()} /></label>
        <label title="Empty = the same as the fade in">Fade out (s)<input type="number" min={0} step={0.5} value={fo} placeholder={f || '0'} onChange={(e) => setFo(e.target.value)} onKeyDown={key} onFocus={(e) => e.currentTarget.select()} /></label>
      </div>
      <div className="dialog-actions"><span>Enter saves and turns record off · Esc skips</span><Button onClick={save}>Save</Button></div>
    </Modal>
  );
}
