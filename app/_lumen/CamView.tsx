'use client';
import { useEffect, useRef } from 'react';
import { skeleton, tracker } from './tracking';

/**
 * The tracking camera on Control: the picture with each person's skeleton, foot spot and number in their own colour, and
 * the groups. Clicking a person calls onPick (Control uses it to put the selected lights on them).
 */
export default function CamView({ onPick, followed }: { onPick?: (id: number) => void; followed?: Set<number> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fol = useRef(followed);
  useEffect(() => { fol.current = followed; }, [followed]);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = canvas.current; if (!c) return;
      const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#050605'; g.fillRect(0, 0, r.width, r.height);
      const v = tracker.video;
      if (!tracker.running || !v || !v.videoWidth) {
        g.fillStyle = '#6b7280'; g.font = '12px sans-serif'; g.textAlign = 'center';
        g.fillText(tracker.loading ? 'Loading the tracker…' : 'Tracking is off — start it on the Tracking screen (⌥9)', r.width / 2, r.height / 2);
        return;
      }
      const vw = v.videoWidth, vh = v.videoHeight, k = Math.min(r.width / vw, r.height / vh);
      const ox = (r.width - vw * k) / 2, oy = (r.height - vh * k) / 2, X = (u: number) => ox + u * vw * k, Y = (q: number) => oy + q * vh * k;
      g.drawImage(v, ox, oy, vw * k, vh * k);
      if (tracker.masks.length) { g.beginPath(); if (tracker.maskInvert) g.rect(0, 0, r.width, r.height); for (const m of tracker.masks) { m.forEach(([u, q], i) => (i ? g.lineTo(X(u), Y(q)) : g.moveTo(X(u), Y(q)))); g.closePath(); } g.fillStyle = '#000000a0'; g.fill('evenodd'); }
      // Each person: their stick figure in their own colour, a spot where their feet are, and their number.
      const R = r.width < 420 ? 8 : 10;
      for (const p of tracker.people) {
        if (p.fade < 0.03) continue;
        const on = fol.current?.has(p.id), a0 = (p.held ? 0.5 : 1) * p.fade;
        const bh = p.box.h * vh * k;
        if (!p.held && p.pose.length) {
          const lw = Math.max(1.2, Math.min(3.5, bh / 45)) * (on ? 1.4 : 1);
          g.lineCap = 'round'; g.lineJoin = 'round';
          for (const [pass, w, colr] of [[0, lw + 2, '#000000aa'], [1, lw, p.color]] as const) {
            g.globalAlpha = a0 * (pass ? 0.95 : 0.6); g.strokeStyle = colr; g.lineWidth = w; g.beginPath();
            for (const [a, b] of skeleton) { const A = p.pose[a], B = p.pose[b]; if (!A || !B || A.vis < 0.3 || B.vis < 0.3) continue; g.moveTo(X(A.u), Y(A.v)); g.lineTo(X(B.u), Y(B.v)); }
            g.stroke();
          }
          const head = p.pose[0];
          if (head && head.vis >= 0.35) { g.fillStyle = '#fff'; g.globalAlpha = a0 * 0.9; g.beginPath(); g.arc(X(head.u), Y(head.v), lw * 1.6, 0, Math.PI * 2); g.fill(); }
        } else if (p.held) {
          g.globalAlpha = a0 * 0.6; g.strokeStyle = p.color; g.lineWidth = 1; g.setLineDash([4, 3]);
          g.strokeRect(X(p.box.x), Y(p.box.y), p.box.w * vw * k, bh); g.setLineDash([]);
        }
        // Foot spot (what the lights aim at) with the number just above it.
        const fx = X(p.u), fy = Y(p.v), rx = Math.max(6, Math.min(18, p.box.w * vw * k * 0.35));
        g.globalAlpha = a0; g.strokeStyle = p.color; g.lineWidth = on ? 2.5 : 1.5;
        g.beginPath(); g.ellipse(fx, fy, rx, rx * 0.35, 0, 0, Math.PI * 2); g.stroke();
        const ny = fy - R - 4;
        g.beginPath(); g.arc(fx, ny, R, 0, Math.PI * 2); g.fillStyle = p.color; g.fill();
        if (on) { g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
        g.fillStyle = '#0b0d0c'; g.font = `bold ${R}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(p.id), fx, ny + 0.5);
        g.textBaseline = 'alphabetic'; g.globalAlpha = 1;
      }
      // Cast members hidden from view, drawn faintly where the formation says they are.
      for (const gh of tracker.ghosts) {
        const x = X(gh.u), y = Y(gh.v) - R;
        g.globalAlpha = 0.45; g.setLineDash([3, 3]); g.lineWidth = 1.5; g.strokeStyle = '#e5e7eb';
        g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#e5e7eb'; g.font = `bold ${R}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(gh.id), x, y + 0.5);
        g.textBaseline = 'alphabetic'; g.globalAlpha = 1;
      }
      for (const gr of tracker.groups) { g.strokeStyle = gr.color; g.lineWidth = 2; g.setLineDash([8, 4]); g.strokeRect(X(gr.box.x), Y(gr.box.y), gr.box.w * vw * k, gr.box.h * vh * k); g.setLineDash([]); g.fillStyle = gr.color; g.font = 'bold 10px sans-serif'; g.fillText(gr.name, X(gr.box.x) + 3, Y(gr.box.y + gr.box.h) + 11); }
      if (tracker.frozen) { g.fillStyle = '#000a'; g.fillRect(6, 6, 64, 16); g.fillStyle = '#fbbf24'; g.font = 'bold 10px sans-serif'; g.fillText('PAUSED', 12, 18); }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  const click = (e: React.MouseEvent) => {
    const c = canvas.current, v = tracker.video; if (!c || !v || !onPick) return;
    const r = c.getBoundingClientRect(), vw = v.videoWidth || 16, vh = v.videoHeight || 9, k = Math.min(r.width / vw, r.height / vh);
    const u = (e.clientX - r.left - (r.width - vw * k) / 2) / (vw * k), q = (e.clientY - r.top - (r.height - vh * k) / 2) / (vh * k);
    // The nearest number to the click.
    const R = (r.width < 420 ? 8 : 10) / (vh * k);
    const p = tracker.people.filter((x) => x.fade > 0.03).map((x) => ({ x, d: Math.min(Math.hypot((x.u - u) * vw / vh, x.v - R * 1.4 - q), Math.abs(u - (x.box.x + x.box.w / 2)) * vw / vh + (q > x.box.y && q < x.box.y + x.box.h ? 0 : 1)) })).sort((a, b) => a.d - b.d).find((o) => o.d < Math.max(R * 2.5, 0.05))?.x;
    if (p) onPick(p.id);
  };
  return <canvas ref={canvas} className="cam-mini" onClick={click} title="Click a person to put the selected moving lights on them" />;
}
