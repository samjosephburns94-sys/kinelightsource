'use client';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export function Button({ children, variant = 'default', onClick, disabled = false, title, className = '', size }: { children: React.ReactNode; variant?: 'default' | 'outline' | 'ghost' | 'danger' | 'accent'; onClick?: (e: React.MouseEvent) => void; disabled?: boolean; title?: string; className?: string; size?: 'sm' }) {
  return <button type="button" title={title} disabled={disabled} onClick={onClick} className={`button button-${variant} ${size === 'sm' ? 'button-sm' : ''} ${className}`}>{children}</button>;
}

export function PageHead({ eyebrow, title, text, children }: { eyebrow: string; title: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className="page-heading">
      <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{text && <p>{text}</p>}</div>
      <div className="heading-actions">{children}</div>
    </div>
  );
}

/** Horizontal slider 0..1 with a big hit area. */
export function Slider({ value, onChange, label, display, accent, min = 0, max = 1, step = 0.001, disabled }: { value: number; onChange: (v: number) => void; label?: string; display?: string; accent?: string; min?: number; max?: number; step?: number; disabled?: boolean }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className={'slider' + (disabled ? ' disabled' : '')}>
      {label && <span className="slider-label">{label}</span>}
      <span className="slider-track" style={{ '--pct': `${pct}%`, '--accent': accent || 'var(--lime)' } as React.CSSProperties}>
        <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
      </span>
      {display != null && <b className="slider-value">{display}</b>}
    </label>
  );
}

/** Vertical fader, drag anywhere on it. */
export function Fader({ value, onChange, label, color = 'var(--lime)', sub, onFlash, active, target }: { /** Where it's fading to (drawn as a mark while the fader moves there). */ target?: number; value: number; onChange: (v: number) => void; label: string; color?: string; sub?: string; onFlash?: (on: boolean) => void; active?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent) => {
    const el = ref.current!;
    el.setPointerCapture(e.pointerId);
    const set = (clientY: number) => { const r = el.getBoundingClientRect(); onChange(Math.max(0, Math.min(1, 1 - (clientY - r.top) / r.height))); };
    set(e.clientY);
    const move = (ev: PointerEvent) => set(ev.clientY);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  return (
    <div className={'fader' + (active ? ' active' : '')} style={{ '--fader': color } as React.CSSProperties}>
      <b className="fader-value">{Math.round(value * 100)}</b>
      <div className="fader-track" ref={ref} onPointerDown={drag} role="slider" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} tabIndex={0}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.01 : 0.05;
          const next = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? value + step : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? value - step : e.key === 'Home' ? 0 : e.key === 'End' ? 1 : e.key === 'PageUp' ? value + 0.25 : e.key === 'PageDown' ? value - 0.25 : null;
          if (next == null) return;
          e.preventDefault(); e.stopPropagation(); onChange(Math.max(0, Math.min(1, next)));
        }}>
        <div className="fader-fill" style={{ height: `${value * 100}%` }} />
        <div className="fader-cap" style={{ bottom: `calc(${value * 100}% - 7px)` }} />
        {target != null && Math.abs(target - value) > 0.005 && <div className="fader-target" style={{ bottom: `${target * 100}%` }} title={`Going to ${Math.round(target * 100)}`} />}
      </div>
      {onFlash && <button className="fader-flash" onPointerDown={() => onFlash(true)} onPointerUp={() => onFlash(false)} onPointerLeave={() => onFlash(false)}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); onFlash(true); } }}
        onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFlash(false); } }} onBlur={() => onFlash(false)} title="Hold to flash (mouse, or Enter / Space)">Flash</button>}
      <span className="fader-label" title={label}>{label}</span>
      {sub && <small className="fader-sub">{sub}</small>}
    </div>
  );
}

export function Modal({ children, onClose, className = '', title, eyebrow, wide }: { children: React.ReactNode; onClose: () => void; className?: string; title: string; eyebrow?: string; wide?: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  // Rendered on the page body so it always sits on top (never trapped behind the running order or the timeline).
  return createPortal(
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <section className={`dialog ${wide ? 'dialog-wide' : ''} ${className}`} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="dialog-head">
          <div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2>{title}</h2></div>
          <button className="close-button" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </section>
    </div>,
    document.body,
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, React.ReactNode][]; onChange: (v: T) => void }) {
  return <div className="segmented">{options.map(([k, label]) => <button key={k} type="button" className={value === k ? 'active' : ''} onClick={() => onChange(k)}>{label}</button>)}</div>;
}

export function Empty({ icon, title, text, children }: { icon?: React.ReactNode; title: string; text?: string; children?: React.ReactNode }) {
  return <div className="empty-state">{icon && <div className="empty-icon">{icon}</div>}<strong>{title}</strong>{text && <p>{text}</p>}{children}</div>;
}

export function NumberField({ value, onChange, min, max, step = 1, label, suffix, className = '' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string; suffix?: string; className?: string }) {
  return (
    <label className={'field ' + className}>
      {label && <span>{label}</span>}
      <span className="number-input">
        <input type="number" value={Number.isFinite(value) ? Number(value.toFixed(3)) : 0} min={min} max={max} step={step} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(n); }} />
        {suffix && <em>{suffix}</em>}
      </span>
    </label>
  );
}
