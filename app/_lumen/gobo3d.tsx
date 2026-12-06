'use client';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { goboImage } from './gobos';
import { GoboIcon } from './WheelCards';

/**
 * Gobo pictures as textures for the visualiser: light where it comes through (in the glass's colour, for a coloured
 * glass gobo), black where the metal is. The light's own picture for the slot comes first — the one its button
 * shows: yours, the ones that come with Kinelight, or one from Update gobos — then a library picture with the same
 * name; gobos without a picture use the same drawn pattern the gobo buttons show. So the stage matches what you
 * picked.
 */
const SIZE = 256;
/** Anything darker than this in a picture is metal (the dark grey of a gobo's own disc in a photo or drawing). */
const BLACK = 0.12;
const cache = new Map<string, THREE.CanvasTexture>();

/** A picture read as light: clear or bright is light, dark is metal; only what's inside the gate's circle. `circle` = how much of the picture's width is the gobo's image. */
function cutOut(g: CanvasRenderingContext2D, img: HTMLImageElement, circle: number) {
  const t = document.createElement('canvas'); t.width = t.height = SIZE;
  const tg = t.getContext('2d')!, side = SIZE / Math.max(0.3, Math.min(1, circle));
  tg.drawImage(img, (SIZE - side) / 2, (SIZE - side) / 2, side, side);
  const src = tg.getImageData(0, 0, SIZE, SIZE), out = g.createImageData(SIZE, SIZE), R = SIZE / 2 - 2;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const k = (y * SIZE + x) * 4;
    let r = 0, gg = 0, b = 0;
    if (Math.hypot(x - SIZE / 2, y - SIZE / 2) <= R) {
      const a = src.data[k + 3] / 255;
      r = (1 - a) + a * src.data[k] / 255; gg = (1 - a) + a * src.data[k + 1] / 255; b = (1 - a) + a * src.data[k + 2] / 255;
      const v = Math.max(r, gg, b), lift = v <= BLACK ? 0 : (v - BLACK) / (1 - BLACK) / v;
      r *= lift; gg *= lift; b *= lift;
    }
    out.data[k] = Math.round(r * 255); out.data[k + 1] = Math.round(gg * 255); out.data[k + 2] = Math.round(b * 255); out.data[k + 3] = 255;
  }
  g.putImageData(out, 0, 0);
}

/**
 * The texture for a gobo slot. `pic` is the light's own picture for it (see goboPicInfo), `circle` how much of that
 * picture's width is the gobo's image.
 */
export function goboTexture(label: string, res: string | undefined, seed: number, pic?: string, circle = 1): THREE.CanvasTexture {
  const key = `${pic || ''}|${pic ? circle : ''}|${label}|${res || ''}|${seed}`;
  const hit = cache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, SIZE, SIZE);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 4;
  cache.set(key, tex);
  // The pictures to try, best first; then the drawn pattern.
  const lib = goboImage(label, res);
  const tries: { url: string; circle: number }[] = [...(pic ? [{ url: pic, circle }] : []), ...(lib ? [{ url: lib, circle: 1 }] : [])];
  const drawn = () => {
    // The drawn pattern: light shapes in white on black.
    const svg = renderToStaticMarkup(<GoboIcon label={label} seed={seed} size={SIZE} />)
      .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
      .replace(/class="gobo-plate"/g, 'fill="#000"')
      .replace(/class="gobo-light"/g, 'fill="#fff" stroke="#fff"')
      .replace(/currentColor/g, '#fff');
    const img = new Image();
    img.onload = () => { g.drawImage(img, 0, 0, SIZE, SIZE); tex.needsUpdate = true; };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };
  const next = () => {
    const t = tries.shift(); if (!t) { drawn(); return; }
    const img = new Image();
    // A picture from Update gobos comes from Kinelight's bridge (another address): ask for it in a way that lets it be read.
    if (/^https?:/i.test(t.url)) img.crossOrigin = 'anonymous';
    img.onload = () => { try { cutOut(g, img, t.circle); tex.needsUpdate = true; } catch { next(); } };
    img.onerror = next;
    img.src = t.url;
  };
  next();
  return tex;
}
