'use client';
import { History, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ago, type HistoryEntry } from './history';

/**
 * History: every change this session, newest first. Click one to go back to just after it — nothing is lost,
 * the later changes stay in the list (greyed) until you make a new change, so you can come forward again.
 */
export default function HistoryPanel({ list, pos, onJump, onClose }: { list: HistoryEntry[]; pos: number; onJump: (i: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const down = (e: PointerEvent) => { const el = e.target as HTMLElement; if (box.current && !box.current.contains(el) && !el.closest('.undo-pair')) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', down); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key); };
  }, [onClose]);
  const rows = list.map((e, i) => ({ e, i })).reverse();
  return (
    <div className="history-panel" ref={box} role="dialog" aria-label="History">
      <div className="history-head"><History size={15} /><strong>History</strong><small>{list.length - 1} change{list.length - 1 === 1 ? '' : 's'} this session</small><button onClick={onClose} aria-label="Close"><X size={14} /></button></div>
      <p className="history-hint">Click a step to go back to it. Steps after it stay (greyed) until you change something, so you can come forward again. ⌘Z / ⇧⌘Z step one at a time.</p>
      <ol className="history-list">
        {rows.map(({ e, i }) => (
          <li key={i} className={(i === pos ? 'now ' : '') + (i > pos ? 'ahead' : '')}>
            <button onClick={() => onJump(i)} disabled={i === pos}>
              <span className="history-dot" />
              <span className="history-label">{e.label}</span>
              <small>{i === pos ? 'now' : ago(e.at)}</small>
              {i !== pos && <RotateCcw size={12} className="history-go" />}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
