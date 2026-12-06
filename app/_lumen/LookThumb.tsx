'use client';
import { useEffect, useRef } from 'react';
import { visualState } from './engine';
import { apronOutline, directionFor, floorHit, staticDirection } from './geometry';
import { hexToRgb } from './roles';
import { useLookPhoto } from './lookPhoto';
import { useLook3d } from './look3d';
import type { Look, ShowState } from './types';

/** A quick, low-resolution top-down picture of a look: stage, bars, and where each light lands and in what colour. */
export default function LookThumb({ look, show, width = 260, height = 104 }: { look: Look; show: ShowState; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    c.width = width; c.height = height;
    const g = c.getContext('2d')!;
    const { width: W, depth: D, apronDepth = 0 } = show.stage;
    const placed = show.fixtures.filter((f) => f.position && f.kind !== 'sfx');
    const zMax = Math.max(apronDepth, ...show.trusses.map((t) => t.z), ...placed.map((f) => f.position!.z), 0.5) + 0.8;
    const zMin = -D - 0.6, half = Math.max(W / 2, ...placed.map((f) => Math.abs(f.position!.x))) + 0.8;
    const k = Math.min(width / (half * 2), height / (zMax - zMin));
    const X = (x: number) => width / 2 + x * k, Z = (z: number) => (height - (zMax - zMin) * k) / 2 + (z - zMin) * k;
    g.fillStyle = '#0a0c0b'; g.fillRect(0, 0, width, height);
    g.fillStyle = '#161a17'; g.fillRect(X(-W / 2), Z(-D), W * k, D * k);
    const apron = apronOutline(show);
    if (apron.length) { g.beginPath(); apron.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); g.closePath(); g.fill(); }
    g.strokeStyle = '#3b423c'; g.lineWidth = 1; g.strokeRect(X(-W / 2) + 0.5, Z(-D) + 0.5, W * k - 1, D * k - 1);
    for (const cu of show.curtains || []) { g.strokeStyle = cu.color; g.lineWidth = 2; g.beginPath(); cu.points.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); g.stroke(); }
    g.globalCompositeOperation = 'lighter';
    const legacy = !look.levels;
    for (const f of placed) {
      const vals = look.levels?.[f.id];
      if (!vals && !legacy) continue;
      let rgb: [number, number, number], inten: number, dir;
      const pos = f.position!;
      if (legacy) {
        if (!look.fixtureIds.includes(f.id)) continue;
        rgb = hexToRgb(look.color); inten = (look.intensity ?? 100) / 100; dir = staticDirection(f, show);
      } else {
        const vs = visualState(f, vals!, 0);
        rgb = vs.rgb; inten = vs.intensity * (look.vdim?.[f.id] ?? 1);
        const aim = look.aims?.[f.id];
        dir = vs.moving ? directionFor(f, vs.pan, vs.tilt) : staticDirection(aim ? { ...f, aim } : f, show);
      }
      if (inten < 0.02) continue;
      const hit = floorHit(pos, dir, 40);
      if (!hit.hits) continue;
      const r = Math.max(3, Math.min(26, hit.length * Math.tan(((f.beam?.[1] ?? 25) / 2) * Math.PI / 180) * k));
      const col = `${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)}`;
      const grd = g.createRadialGradient(X(hit.point.x), Z(hit.point.z), 0, X(hit.point.x), Z(hit.point.z), r);
      grd.addColorStop(0, `rgba(${col},${0.85 * inten})`); grd.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = grd; g.beginPath(); g.arc(X(hit.point.x), Z(hit.point.z), r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(${col},${0.25 * inten})`; g.lineWidth = 1; g.beginPath(); g.moveTo(X(pos.x), Z(pos.z)); g.lineTo(X(hit.point.x), Z(hit.point.z)); g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    for (const f of placed) {
      const vals = look.levels?.[f.id];
      const on = legacy ? look.fixtureIds.includes(f.id) : !!vals && visualState(f, vals, 0).intensity > 0.02;
      g.fillStyle = on ? '#e7e9e4' : '#3b423c';
      g.fillRect(Math.round(X(f.position!.x)) - 1, Math.round(Z(f.position!.z)) - 1, 3, 3);
    }
  }, [look, show, width, height]);
  // A photo from the tracking camera, if one was taken; otherwise the look in 3D (always the same angle); otherwise
  // (until that's made) the drawing from above.
  const photo = useLookPhoto(look.id, !!look.photo), pic = useLook3d(look), shown = photo || pic;
  return <>{shown && <img className={'look-thumb look-photo' + (photo ? '' : ' look-3d')} src={shown} alt="" />}<canvas ref={ref} className={'look-thumb' + (shown ? ' behind' : '')} width={width} height={height} aria-hidden="true" /></>;
}
