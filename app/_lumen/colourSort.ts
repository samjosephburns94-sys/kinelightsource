// Groups in colour order (Control's group buttons and faders, the Groups page, the phone).
/** Sort groups by colour: round the colour wheel from red, greys and whites last; the same colour by name. */
export function hueOf(hex: string) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex || ''); if (!m) return 999;
  const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.12) return 400 + (1 - mx); // greys / white / black after the colours
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return ((h * 60) + 360) % 360;
}
export function byColour(a: { color: string; name: string }, b: { color: string; name: string }) {
  return hueOf(a.color) - hueOf(b.color) || a.color.localeCompare(b.color) || a.name.localeCompare(b.name, undefined, { numeric: true });
}
