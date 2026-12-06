// Update gobos: each patched light's gobo wheels and pictures, from the Open Fixture Library (OFL) on GitHub.
// A light the OFL has (same maker and model) gets its latest wheel layout and the picture of every gobo on it.
// A light from another library (Avolites, own profiles) is looked up in the OFL by maker and name; when found, its
// wheel slots take that light's pictures in order. Anything still without a picture is matched by its name ("Stars",
// "Bubbles"…) to the closest gobo in the OFL's whole gobo collection.
import { promises as fs, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { profileFromOfl } from './ofl-profile.mjs';

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const words = (s) => norm(s).split(' ').filter(Boolean);
const flat = (s) => norm(s).replace(/ /g, '');
const IMG = /\.(svg|png|jpe?g|gif|webp)$/i;
/**
 * How well a library name fits a light's model (0…10). Model numbers must all be there ("Spot 360" is never a
 * "Spot 110"); every word of the model there scores 0.6 or more; an exact match is 10.
 */
function modelScore(model, candidate) {
  const a = words(model), fc = flat(candidate.replace(/-/g, ' ')), fm = a.join('');
  if (!a.length || !fc) return 0;
  if (fm === fc) return 10;
  // Every word of the model must be in the name (spaces don't matter: "MAC 250" = "MAC250"), its numbers as whole numbers.
  const nums = new Set(fc.match(/\d+/g) || []);
  if (a.some((w) => !fc.includes(w)) || (fm.match(/\d+/g) || []).some((n) => !nums.has(n))) return 0;
  return 0.6 + 0.4 * (fm.length / fc.length);
}

/** Every gobo picture in the OFL: { key, file, name, keywords }. */
async function goboCatalogue(oflDir) {
  const dir = join(oflDir, 'resources/gobos'), out = [];
  let files = []; try { files = await fs.readdir(dir); } catch { return out; }
  for (const f of files) {
    if (!IMG.test(f)) continue;
    const key = f.replace(IMG, '');
    let name = key.replace(/-/g, ' '), keywords = '';
    try { const meta = JSON.parse(await fs.readFile(join(dir, key + '.json'), 'utf8')); name = meta.name || name; keywords = Array.isArray(meta.keywords) ? meta.keywords.join(' ') : meta.keywords || ''; } catch {}
    if (!out.some((g) => g.key === key)) out.push({ key, file: join(dir, f), name, keywords });
  }
  return out;
}

/** A slot's resource ("stars", or "aliases/gobos.co.uk/123") → the picture file in the OFL. */
async function resolveResource(oflDir, cat, res) {
  if (!res) return null;
  const direct = cat.find((g) => g.key === res);
  if (direct) return direct;
  const m = res.match(/^aliases\/(.+)\/([^/]+)$/);
  if (m) {
    try {
      const map = JSON.parse(await fs.readFile(join(oflDir, 'resources/gobos/aliases', m[1] + '.json'), 'utf8'));
      const v = map[m[2]] ?? map.gobos?.[m[2]];
      const key = typeof v === 'string' ? v : v?.gobo || v?.resource || v?.key;
      if (key) return cat.find((g) => g.key === String(key).replace(/^gobos\//, '')) || null;
    } catch {}
  }
  const tail = res.split('/').pop();
  return cat.find((g) => g.key === tail) || null;
}

/** The closest gobo to a slot's name; plain "Gobo 3" style names match nothing. */
function byName(cat, label) {
  const key = norm(String(label).replace(/\(split\)/, ''));
  if (!key || /^(gobo|slot|pattern|image|wheel)( \d+)?$/.test(key) || /^open/.test(key) || /prism|shake|rotat|spin|index/.test(key)) return null;
  const syn = { line: 'bar', lines: 'bars', dot: 'circles', dots: 'circles', petal: 'rose' };
  const ws = key.split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w)).flatMap((w) => (syn[w] ? [w, syn[w]] : [w]));
  let best = null, score = 0;
  for (const g of cat) {
    const name = norm(g.name), kw = norm(g.keywords);
    let s = name === key ? 10 : name.includes(key) || key.includes(name) ? 6 : 0;
    for (const w of ws) { const stem = w.replace(/s$/, ''); if (name.split(' ').some((x) => x.replace(/s$/, '') === stem)) s += 2; else if (kw.includes(stem)) s += 1; }
    if (s > 0) s -= 0.3 * name.split(' ').filter((x) => !key.includes(x.replace(/s$/, ''))).length;
    if (s > score) { score = s; best = g; }
  }
  return score >= 1.4 ? best : null;
}

/** The OFL fixture for a light: by its OFL keys, else by maker and model name. */
async function findFixture(oflDir, makers, t) {
  const tryFile = async (mk, fk) => { try { return { mk, fk, value: JSON.parse(await fs.readFile(join(oflDir, 'fixtures', mk, fk + '.json'), 'utf8')) }; } catch { return null; } };
  if (t.manufacturerKey && t.fixtureKey) { const hit = await tryFile(t.manufacturerKey, t.fixtureKey); if (hit) return { ...hit, how: 'ofl' }; }
  const man = flat(t.manufacturer);
  const mks = Object.entries(makers).filter(([k, v]) => k !== '$schema' && man && (flat(v?.name) === man || flat(k) === man || (flat(v?.name).length > 3 && (man.includes(flat(v?.name)) || flat(v?.name).includes(man))))).map(([k]) => k);
  let best = null, bestS = 0;
  for (const mk of mks) {
    let files = []; try { files = (await fs.readdir(join(oflDir, 'fixtures', mk))).filter((f) => f.endsWith('.json')); } catch { continue; }
    for (const f of files) {
      const fk = f.slice(0, -5);
      const s = modelScore(t.model, fk);
      if (s > bestS) { bestS = s; best = fk; }
      if (s >= 10) break;
    }
    if (bestS >= 10) { const hit = await tryFile(mk, best); if (hit) return { ...hit, how: 'name' }; }
    if (best && bestS >= 0.6) { const hit = await tryFile(mk, best); if (hit) return { ...hit, how: 'name' }; }
  }
  return null;
}

// ---------- QLC+ fixtures: a picture for every gobo slot on ~900 lights ----------
const unxml = (v = '') => v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
let qlcIndex = null;
async function qlcList(qlcDir) {
  if (qlcIndex) return qlcIndex;
  const root = join(qlcDir, 'resources/fixtures'), list = [];
  let dirs = []; try { dirs = await fs.readdir(root); } catch { return (qlcIndex = list); }
  for (const d of dirs) {
    let files = []; try { files = (await fs.readdir(join(root, d))).filter((f) => f.endsWith('.qxf')); } catch { continue; }
    for (const f of files) list.push({ dir: d, file: join(root, d, f), base: f.slice(0, -4) });
  }
  return (qlcIndex = list);
}
async function findQlc(qlcDir, t) {
  const man = flat(t.manufacturer);
  if (!man || !flat(t.model)) return null;
  const list = (await qlcList(qlcDir)).filter((x) => { const d = flat(x.dir); return d === man || (d.length > 3 && (man.includes(d) || d.includes(man))); });
  let best = null, bestS = 0;
  for (const x of list) {
    const s = modelScore(t.model, x.base.slice(x.dir.length + 1) || x.base);
    if (s > bestS) { bestS = s; best = x; }
  }
  if (!best || bestS < 0.6) return null;
  const xml = await fs.readFile(best.file, 'utf8');
  const model2 = unxml(xml.match(/<Model>([^<]*)<\/Model>/)?.[1] || best.base), man2 = unxml(xml.match(/<Manufacturer>([^<]*)<\/Manufacturer>/)?.[1] || best.dir);
  const wheels = [];
  for (const m of xml.matchAll(/<Channel Name="([^"]*)"[^>]*>([\s\S]*?)<\/Channel>/g)) {
    if (!/<Group[^>]*>Gobo<\/Group>/.test(m[2])) continue;
    const slots = [];
    for (const c of m[2].matchAll(/<Capability Min="(\d+)" Max="(\d+)"([^>]*)>([^<]*)<\/Capability>/g)) {
      const res = c[3].match(/Res1?="([^"]*)"/)?.[1] || '';
      slots.push({ d: [Number(c[1]), Number(c[2])], l: unxml(c[4]).trim(), res: IMG.test(res) ? res : '' });
    }
    if (slots.some((x) => x.res)) wheels.push({ name: unxml(m[1]), slots });
  }
  return wheels.length ? { name: `${man2} ${model2}`, wheels } : null;
}
/** The QLC+ picture for each of a light's gobo slots: wheel by name (else in order), slot by its DMX range (else name, else order). */
function mapQlc(qlc, mine) {
  const out = {}, used = new Set();
  const ourWheels = mine.filter((w) => w.slots?.length);
  ourWheels.forEach((w) => {
    let q = qlc.wheels.find((x) => !used.has(x) && norm(x.name) === norm(w.name));
    if (!q) q = qlc.wheels.find((x) => !used.has(x));
    if (!q) return; used.add(q);
    const qs = q.slots.filter((x) => x.res && !/shak|rotat|spin|scroll/i.test(x.l));
    w.slots.forEach((sl, si) => {
      if (/^open/i.test(sl.l)) return;
      let hit = null, over = 0;
      for (const x of qs) { const o = Math.min(sl.d[1], x.d[1]) - Math.max(sl.d[0], x.d[0]); if (o >= 0 && o + 1 > over) { over = o + 1; hit = x; } }
      if (!hit) hit = qs.find((x) => norm(x.l) === norm(sl.l)) || qs.filter((x) => !/^open/i.test(x.l))[si - (w.slots[0] && /^open/i.test(w.slots[0].l) ? 1 : 0)];
      if (hit && !/open\.svg$/i.test(hit.res)) (out[w.name] ||= {})[sl.l] = hit.res;
    });
  });
  return out;
}

/**
 * types: [{ key, manufacturer, model, manufacturerKey?, fixtureKey?, wheels: [{ name, slots: [{ l, d }] }] }]
 * → [{ key, how, oflName, qlcName, profile, pics: { channel: { label: '/gobo-pic/file' } } }]
 */
export async function updateGobos({ oflDir, ensureOfl, qlcDir, ensureQlc, goboDir, types }) {
  await ensureOfl();
  let haveQlc = true; try { await ensureQlc(); } catch { haveQlc = false; }
  const cat = await goboCatalogue(oflDir);
  let makers = {}; try { makers = JSON.parse(await fs.readFile(join(oflDir, 'fixtures/manufacturers.json'), 'utf8')); } catch {}
  await fs.mkdir(goboDir, { recursive: true });
  const copy = async (g) => {
    const name = g.key.replace(/[^A-Za-z0-9_-]+/g, '_') + extname(g.file).toLowerCase();
    const to = join(goboDir, name);
    if (!existsSync(to)) await fs.copyFile(g.file, to);
    return '/gobo-pic/' + name;
  };
  const out = [];
  for (const t of types || []) {
    const pics = {}, put = (ch, l, url) => { (pics[ch] ||= {}); if (!pics[ch][l]) pics[ch][l] = url; };
    let profile = null, how = null, oflName = null, qlcName = null;
    // 1. QLC+: the light's own gobo pictures, slot by slot.
    const qlc = haveQlc ? await findQlc(qlcDir, t).catch(() => null) : null;
    if (qlc) {
      qlcName = qlc.name;
      const mapped = mapQlc(qlc, t.wheels || []);
      for (const [ch, m] of Object.entries(mapped)) for (const [l, res] of Object.entries(m)) {
        const from = join(qlcDir, 'resources/gobos', res);
        if (!existsSync(from)) continue;
        const name = 'qlc_' + res.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/_(svg|png|jpe?g|gif|webp)$/i, '') + extname(res).toLowerCase();
        const to = join(goboDir, name); if (!existsSync(to)) await fs.copyFile(from, to);
        put(ch, l, '/gobo-pic/' + name);
      }
    }
    // 2. The OFL: the light's latest wheel layout, and its pictures where it has them.
    const found = await findFixture(oflDir, makers, t).catch(() => null);
    if (found) {
      how = found.how; oflName = `${makers[found.mk]?.name || found.mk} ${found.value.name}`;
      try { profile = profileFromOfl(found.value, found.mk, found.fk, makers[found.mk]?.name); } catch { profile = null; }
      for (const [ch, list] of Object.entries(profile?.ranges || {})) for (const r of list) {
        if (pics[ch]?.[r.l] || r.t !== 'slot' || r.c || !/gobo/.test(profile.roles?.[ch] || '')) continue;
        const g = (await resolveResource(oflDir, cat, r.g)) || byName(cat, r.l);
        if (g) put(ch, r.l, await copy(g));
      }
    }
    // 3. Anything named but still without a picture: the closest gobo by name.
    for (const w of t.wheels || []) for (const sl of w.slots || []) { if (pics[w.name]?.[sl.l]) continue; const g = byName(cat, sl.l); if (g) put(w.name, sl.l, await copy(g)); }
    out.push({ key: t.key, how, oflName, qlcName, profile, pics });
  }
  return { types: out, gobos: cat.length, qlc: haveQlc };
}

/** Serve a stored gobo picture. */
export async function goboPic(goboDir, name) {
  if (!/^[A-Za-z0-9_-]+\.(svg|png|jpe?g|gif|webp)$/i.test(name)) return null;
  try { return { body: await fs.readFile(join(goboDir, name)), type: { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }[extname(name).toLowerCase()] }; } catch { return null; }
}
