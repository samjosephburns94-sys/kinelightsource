// Gobo pictures from the Open Fixture Library (public/gobos). Black is the metal, clear is where light comes through.
// [file, name, keywords]
export const goboCatalogue: [string, string, string][] = [
  ["1-vertical-bar.png", "1 vertical bars", "lines"],
  ["10-circles.svg", "10 circles", "dots"],
  ["3-fold-spiral.svg", "3-fold spiral", "three-fold"],
  ["3-fold-swirl.svg", "Swirl", "twist"],
  ["3-segment-ring.svg", "3-segment ring", "three ring segments"],
  ["32-circles.png", "32 circles", "dots"],
  ["4-line-arranged-dots.png", "2 lines with 4 dots each", "lines circles"],
  ["4-vertical-bars.svg", "4 vertical bars", "lines"],
  ["5-fold-swirl-inverted.png", "5-fold swirl (inverted)", "spiral five-fold"],
  ["5-fold-swirl.svg", "5-fold swirl", "spiral five-fold"],
  ["5-pointed-compass-rose-star.svg", "5-pointed compass-rose star", "five-pointed"],
  ["5-pointed-star.svg", "5-Pointed Star", "five-pointed pentagram"],
  ["6-mouse-heads.svg", "6 mouse heads", "mice animals"],
  ["8-radial-dot-rows.svg", "8 radial dot rows", "eight radial dots"],
  ["8-radial-ellipse-rows.svg", "8 radial ellipse rows", "eight radial ellipses"],
  ["angular-splotches.svg", "Angular splotches", "angular splotches blocks"],
  ["biohazard.svg", "Biohazard", "warning virus viral"],
  ["bokeh-dot-cluster.svg", "Bokeh dot cluster", "bokeh dots circles bubbles"],
  ["bubbles.svg", "Bubbles", "circles"],
  ["caro-flower.svg", "Caro Flower", "flower floral petals"],
  ["circle-outline.png", "Circle Outline", "frame"],
  ["circled-clock-face.svg", "Circled clock face", "time"],
  ["circular-beams.svg", "Circular Beams", "beam"],
  ["circular-droplets.png", "Circular droplets", "rain droplet"],
  ["circular-drops.svg", "Circular Drops", "drop raindrop"],
  ["clockwork.svg", "Clockwork", "gears cogs"],
  ["comets.png", "comets", "circles dots"],
  ["crescent.svg", "Crescent", "elliptic eclipse"],
  ["daisy-flower.svg", "Daisy flower", "petals"],
  ["diagonal-slashes.svg", "Diagonal slashes", "bars shards shattered triangles"],
  ["dot-spiral.svg", "Dot spiral", "milkyway galaxy stars"],
  ["double-lines-star.svg", "Double Lines Star", "star lines rays"],
  ["edge-touching-circles.png", "Edge-touching Circles", "beam"],
  ["fragmented-star.svg", "Fragmented Star", "star fragment"],
  ["glass-raindrops-on-window.png", "Raindrops on window", "glass waves water"],
  ["glass-red-10-circles.svg", "Red with 10 circles", "glass dots"],
  ["hypnotic-swirl.svg", "Hypnotic Swirl", "swirl hypnotic"],
  ["organic-fractures.svg", "Organic fractures", "asymmetrical organic fractures cracks branching veins network abstract irregular"],
  ["pointed-grid.png", "pointed grid", "grid"],
  ["quarter-mark.png", "quarter mark", "grid"],
  ["rays.png", "rays", "lines"],
  ["rose-petal-abstract.png", "Rose petal abstract", "flower"],
  ["rose-petal.svg", "Rose petal", "flower"],
  ["shards.png", "shards", "shards"],
  ["square-arrows.svg", "Square Arrows", "arrows square directional"],
  ["square-outline.svg", "Square outline", "frame"],
  ["stars.png", "Stars", "star"],
  ["stones.svg", "Stones", "pebbles rocks texture"],
  ["striped-iris.svg", "Striped Iris", "iris stripe"],
  ["tiny-stars.png", "tiny stars", "stars"],
  ["triangle-hexagon-pattern.svg", "Triangle/hexagon pattern", "honeycomb"],
  ["triangle-outline.png", "Triangle Outline", "frame"],
  ["vibrating-triangle.svg", "Vibrating triangle", "triangular"],
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const cache = new Map<string, string | null>();

/**
 * The picture for a gobo slot: the library's own image when the profile names one, otherwise the closest match
 * by name ("Stars", "Bubbles", "Rose petal"…). Plain "Gobo 3" style names have no picture.
 */
export function goboImage(label: string, resource?: string): string | null {
  if (resource) { const hit = goboCatalogue.find(([f]) => f.replace(/\.\w+$/, '') === resource); if (hit) return '/gobos/' + hit[0]; }
  const key = norm(label.replace(/\(split\)/, ''));
  if (cache.has(key)) return cache.get(key)!;
  let best: string | null = null, score = 0;
  if (key && !/^(gobo|slot|pattern|image)( \d+)?$/.test(key) && !/^open/.test(key)) {
    const syn: Record<string, string> = { line: 'bar', lines: 'bars', dot: 'circles', dots: 'circles', petal: 'rose' };
    const words = key.split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w)).flatMap((w) => (syn[w] ? [w, syn[w]] : [w]));
    for (const [f, n, k] of goboCatalogue) {
      const name = norm(n), kw = norm(k);
      let s = name === key ? 10 : name.includes(key) || key.includes(name) ? 6 : 0;
      for (const w of words) { const stem = w.replace(/s$/, ''); if (name.split(' ').some((x) => x.replace(/s$/, '') === stem)) s += 2; else if (kw.includes(stem)) s += 1; }
      // Prefer the plainest match: fewer words in its name that the slot didn't mention.
      if (s > 0) s -= 0.3 * name.split(' ').filter((x) => !key.includes(x.replace(/s$/, ''))).length;
      if (s > score) { score = s; best = '/gobos/' + f; }
    }
  }
  const out = score >= 1.4 ? best : null;
  cache.set(key, out);
  return out;
}

/** The key a gobo picture is kept under: one per light type, wheel channel and slot. */
export const goboKey = (f: { manufacturer: string; model: string }, channel: string, label: string) => `${f.manufacturer}|${f.model}|${channel}|${label}`;

/**
 * Gobo pictures that come with Kinelight, cut from the makers' wheel drawings (public/gobos/<maker>/).
 * Ayrton Karif-LT: "Gobo 1" is the 9-slot rotating wheel, "Gobo 2" the 39-slot static wheel. Ayrton Diablo-S: one
 * rotating wheel, R1–R7.
 */
export function builtInGoboPic(f: { manufacturer: string; model: string }, channel: string, label: string): string | undefined {
  if (f.manufacturer !== 'Ayrton') return undefined;
  const n = Number(label.match(/^(?:gobo\s*|r)(\d+)$/i)?.[1]);
  if (!n) return undefined;
  if (/^karif[- ]?lt$/i.test(f.model)) {
    if (channel === 'Gobo 1' && n <= 9) return `/gobos/ayrton/karif-lt-rot-${n}.png`;
    if (channel === 'Gobo 2' && n <= 39) return `/gobos/ayrton/karif-lt-static-${String(n).padStart(2, '0')}.png`;
  }
  if (/^diablo/i.test(f.model) && channel === 'Gobo Wheel' && /^r\d/i.test(label) && n <= 7) return `/gobos/ayrton/diablo-s-r${n}.png`;
  return undefined;
}

/**
 * A light's own picture for a slot, ready to use as an <img> src: one you uploaded first, then the ones that come with
 * Kinelight, then one from Update gobos.
 */
export function goboPicFor(pics: Record<string, string> | undefined, base: string, f: { manufacturer: string; model: string }, channel: string, label: string): string | undefined {
  const v = pics?.[goboKey(f, channel, label)];
  if (v?.startsWith('data:')) return v;
  return builtInGoboPic(f, channel, label) || (!v ? undefined : v.startsWith('/') ? base + v : v);
}

/**
 * The same picture for the 3D view, with how much of its width is the gobo's image. The pictures that come with
 * Kinelight show the whole gobo in its holder, so only the middle of them is what the light throws; your own
 * pictures and the ones from Update gobos are used edge to edge, as their buttons show them.
 */
export function goboPicInfo(pics: Record<string, string> | undefined, base: string, f: { manufacturer: string; model: string }, channel: string, label: string): { url: string; circle: number } | undefined {
  const v = pics?.[goboKey(f, channel, label)];
  if (v?.startsWith('data:')) return { url: v, circle: 1 };
  const own = builtInGoboPic(f, channel, label);
  if (own) return { url: own, circle: /diablo/.test(own) ? 0.8 : 0.86 };
  return !v ? undefined : { url: v.startsWith('/') ? base + v : v, circle: 1 };
}

/** An uploaded picture, made square and small (160 px) so it keeps the show file light. */
export function readGoboPicture(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const n = 160, c = document.createElement('canvas'); c.width = c.height = n;
      const g = c.getContext('2d'); if (!g) { reject(Error('no canvas')); return; }
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, n, n);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(Error('not a picture')); };
    img.src = url;
  });
}

/** Ask for a picture file (for a gobo slot). */
export function pickPicture(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*';
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}
