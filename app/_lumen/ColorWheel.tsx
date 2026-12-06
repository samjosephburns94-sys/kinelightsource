'use client';
import { useEffect, useRef } from 'react';
import { hsvToRgb, rgbToHex, rgbToHsv } from './roles';

/** Hue / saturation wheel. Drag to pick; the marker shows the current colour. */
export default function ColorWheel({ rgb, onChange, size = 132 }: { rgb: [number, number, number]; onChange: (rgb: [number, number, number]) => void; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!; const ctx = c.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1, px = Math.round(size * dpr);
    c.width = px; c.height = px;
    const img = ctx.createImageData(px, px);
    const r = px / 2;
    for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
      const dx = x - r, dy = y - r, d = Math.hypot(dx, dy) / r;
      const k = (y * px + x) * 4;
      if (d > 1) { img.data[k + 3] = 0; continue; }
      const h = (Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1;
      const [cr, cg, cb] = hsvToRgb(h, d, 1);
      img.data[k] = cr * 255; img.data[k + 1] = cg * 255; img.data[k + 2] = cb * 255; img.data[k + 3] = d > 0.985 ? (1 - d) * 255 * 60 : 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [size]);
  const [h, s] = rgbToHsv(rgb);
  const mx = size / 2 + Math.cos(h * 2 * Math.PI) * s * (size / 2), my = size / 2 + Math.sin(h * 2 * Math.PI) * s * (size / 2);
  const pick = (e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const set = (cx: number, cy: number) => { const r = el.getBoundingClientRect(); const dx = cx - r.left - size / 2, dy = cy - r.top - size / 2; const sat = Math.min(1, Math.hypot(dx, dy) / (size / 2)); onChange(hsvToRgb((Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1, sat, 1)); };
    set(e.clientX, e.clientY);
    const move = (ev: PointerEvent) => set(ev.clientX, ev.clientY);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  // Keyboard: ← → turn the hue, ↑ ↓ change how saturated (white at the centre).
  const key = (e: React.KeyboardEvent) => {
    const st = e.shiftKey ? 0.1 : 0.02;
    const dh = e.key === 'ArrowRight' ? st : e.key === 'ArrowLeft' ? -st : 0, ds = e.key === 'ArrowUp' ? st : e.key === 'ArrowDown' ? -st : 0;
    if (!dh && !ds) return;
    e.preventDefault(); e.stopPropagation();
    onChange(hsvToRgb((h + dh + 1) % 1, Math.max(0, Math.min(1, s + ds)), 1));
  };
  return <div className="color-wheel" style={{ width: size, height: size }} onPointerDown={pick} tabIndex={0} role="slider" aria-label="Colour (arrow keys: ← → hue, ↑ ↓ saturation)" aria-valuenow={Math.round(h * 360)} aria-valuemin={0} aria-valuemax={360} aria-valuetext={rgbToHex(rgb)} onKeyDown={key}><canvas ref={canvas} style={{ width: size, height: size }} /><i style={{ left: mx, top: my, background: rgbToHex(rgb) }} /></div>;
}
