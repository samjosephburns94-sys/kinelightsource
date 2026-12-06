'use client';
import { useRef, useState } from 'react';
import { useLumen } from './context';

/**
 * A light's fixture number, edited freely: type the new number (clear it, retype it), and it's set when you press
 * Enter or click away. A number another light already has is refused (with a note saying which light has it).
 */
export default function FidField({ id, className = '', label }: { id: number; className?: string; label?: string }) {
  const L = useLumen();
  const f = L.show.fixtures.find((x) => x.id === id);
  const [text, setText] = useState(String(f?.fid ?? ''));
  const [focus, setFocus] = useState(false);
  const cancel = useRef(false);
  if (!f) return null;
  const commit = () => {
    if (cancel.current) { cancel.current = false; return; }
    const n = Math.round(Number(text));
    if (!text.trim() || !Number.isFinite(n) || n < 1) { setText(String(f.fid)); return; }
    if (n === f.fid) return;
    const other = L.show.fixtures.find((x) => x.id !== f.id && x.fid === n);
    if (other) { L.notify(`Fixture ${n} is already ${other.name}`); setText(String(f.fid)); return; }
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (x.id === f.id ? { ...x, fid: n } : x)) }));
    L.notify(`${f.name} is now fixture ${n}`);
  };
  const input = <input className={'fid-input ' + className} type="text" inputMode="numeric" value={focus ? text : String(f.fid)} aria-label="Fixture number"
    onFocus={(e) => { setText(String(f.fid)); setFocus(true); const el = e.currentTarget; requestAnimationFrame(() => el.select()); }} onBlur={() => { setFocus(false); commit(); }}
    onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { cancel.current = true; e.currentTarget.blur(); } }} />;
  return label ? <label className="field"><span>{label}</span><span className="number-input">{input}</span></label> : input;
}
