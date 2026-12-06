'use client';
import { GripHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type Rect = { x: number; y: number; w: number; h: number };
let top = 60;

/**
 * A small window that floats over the screen: drag it by its title bar, resize it from the bottom-right corner.
 * Where it is and how big are remembered (per window). Arrow keys on the title bar move it; ⇧ + arrows resize it.
 */
export default function FloatPanel({ id, title, initial, onClose, children, extra }: { id: string; title: React.ReactNode; initial: Rect; onClose: () => void; children: React.ReactNode; extra?: React.ReactNode }) {
  const key = `lumen-float-${id}`;
  const [r, setR] = useState<Rect>(() => { try { const v = JSON.parse(localStorage.getItem(key) || ''); if (v && typeof v.x === 'number') return v; } catch { /* ignore */ } return initial; });
  const box = useRef<HTMLDivElement>(null);
  // Clicking a window brings it in front of the others.
  const [z, setZ] = useState(() => ++top);
  const front = () => { if (z < top) setZ(++top); };
  // Keep it on screen.
  const fit = (q: Rect): Rect => {
    const W = window.innerWidth, H = window.innerHeight;
    const w = Math.max(220, Math.min(W - 20, q.w)), h = Math.max(150, Math.min(H - 20, q.h));
    return { w, h, x: Math.max(4, Math.min(W - 80, q.x)), y: Math.max(4, Math.min(H - 40, q.y)) };
  };
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(r)); } catch { /* ignore */ } }, [key, r]);
  useEffect(() => { const on = () => setR((q) => fit(q)); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);

  const drag = (mode: 'move' | 'size') => (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select') && mode === 'move') return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, start = r;
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0, dy = m.clientY - y0;
      setR(fit(mode === 'move' ? { ...start, x: start.x + dx, y: start.y + dy } : { ...start, w: start.w + dx, h: start.h + dy }));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const key2 = (e: React.KeyboardEvent) => {
    const d = e.shiftKey ? 0 : 20, s = e.shiftKey ? 20 : 0;
    const map: Record<string, [number, number, number, number]> = { ArrowLeft: [-d, 0, -s, 0], ArrowRight: [d, 0, s, 0], ArrowUp: [0, -d, 0, -s], ArrowDown: [0, d, 0, s] };
    const m = map[e.key]; if (!m) return;
    e.preventDefault(); e.stopPropagation();
    setR((q) => fit({ x: q.x + m[0], y: q.y + m[1], w: q.w + m[2], h: q.h + m[3] }));
  };
  return (
    <div className="float-panel" ref={box} style={{ left: r.x, top: r.y, width: r.w, height: r.h, zIndex: z }} onPointerDownCapture={front} role="dialog" aria-label={typeof title === 'string' ? title : id}>
      <div className="fp-head" onPointerDown={drag('move')} tabIndex={0} onKeyDown={key2} title="Drag to move · arrow keys move it, ⇧ + arrows resize it">
        <GripHorizontal size={13} className="fp-grip" />
        <strong>{title}</strong>
        {extra}
        <button className="fp-close" onClick={onClose} aria-label="Close"><X size={13} /></button>
      </div>
      <div className="fp-body">{children}</div>
      <div className="fp-resize" onPointerDown={drag('size')} title="Drag to resize" />
    </div>
  );
}
