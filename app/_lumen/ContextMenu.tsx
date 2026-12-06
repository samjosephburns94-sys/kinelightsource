'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type MenuItem = { label: string; icon?: ReactNode; hint?: string; run: () => void; disabled?: boolean; danger?: boolean } | 'sep';
export type MenuAt = { x: number; y: number; title?: string; items: MenuItem[] };

/** A right-click menu at the mouse. Closes on a click elsewhere, Esc, scroll or when an item runs. */
export default function ContextMenu({ at, onClose }: { at: MenuAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', key, true); window.addEventListener('scroll', onClose, true); window.addEventListener('blur', onClose);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', key, true); window.removeEventListener('scroll', onClose, true); window.removeEventListener('blur', onClose); };
  }, [onClose]);
  // Keep it on screen.
  const h = at.items.length * 34 + (at.title ? 30 : 0) + 12;
  const style = { left: Math.min(at.x, window.innerWidth - 236), top: at.y + h > window.innerHeight ? Math.max(8, at.y - h) : at.y };
  return createPortal(
    <div ref={ref} className="ctx-menu" role="menu" style={style} onContextMenu={(e) => e.preventDefault()}>
      {at.title && <div className="ctx-title">{at.title}</div>}
      {at.items.map((it, i) => it === 'sep' ? <hr key={i} /> : (
        <button key={i} role="menuitem" disabled={it.disabled} className={it.danger ? 'danger' : ''} title={it.hint} onClick={() => { onClose(); it.run(); }}>{it.icon}<span>{it.label}</span></button>
      ))}
    </div>,
    document.body,
  );
}
