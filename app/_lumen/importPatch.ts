/**
 * Importing a fixture list (a patch) from a CSV file — an Avolites Titan "Fixtures" export, or any spreadsheet with
 * columns for the fixture type, its mode, universe and address. Each fixture type is matched to a profile in the
 * library (mode chosen by its channel count); the user checks the matches, then it's patched over the universes.
 */
import { emptyShow, fixtureFromProfile, groupColors } from './store';
import type { Fixture, Group, Profile, ShowState, Universe } from './types';

export type PatchRow = { fid: number | null; type: string; manufacturer: string; mode: string; channels: number | null; universe: number; address: number; legend: string };
export type TypeMatch = {
  key: string; type: string; manufacturer: string; mode: string; channels: number | null; count: number;
  /** Chosen profile and mode (null = not found: a placeholder with plain channels is patched instead). */
  profile: Profile | null; modeIndex: number;
  /** How sure the automatic match is (0..1), and a few other likely profiles. */
  score: number; suggestions: { profile: Profile; modeIndex: number; score: number }[];
};

// ---------- CSV ----------

/** Splits CSV text into rows of cells (quotes, doubled quotes, commas or semicolons or tabs, CR/LF). */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/\t/g)?.length || 0) > (first.match(/,/g)?.length || 0) ? '\t' : (first.match(/;/g)?.length || 0) > (first.match(/,/g)?.length || 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim())) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

const col = (head: string[], ...names: RegExp[]) => { for (const n of names) { const i = head.findIndex((h) => n.test(h)); if (i >= 0) return i; } return -1; };

/** The channel count written in a mode name: "19 DMX" → 19, "Mode 2 (16ch)" → 16, "Dimmer" → 1. */
export function channelsInMode(mode: string, type = ''): number | null {
  const m = mode.match(/(\d+)\s*(?:ch|chan|channel|dmx|-ch|ch\.)/i) || mode.match(/^\s*(\d+)\b/) || mode.match(/\((\d+)\)/);
  if (m) return Number(m[1]);
  if (/^dimmer$/i.test(mode.trim()) || /^dimmer$/i.test(type.trim())) return 1;
  return null;
}

/** Reads the rows of a patch file. Returns the fixtures, or why it couldn't. */
export function readPatch(text: string): { rows: PatchRow[]; skipped: number } | { error: string } {
  const cells = parseCsv(text.replace(/^﻿/, ''));
  if (cells.length < 2) return { error: 'The file has no fixture rows' };
  // The header is usually the first row; a sheet with a title above the table has it a few rows down.
  const hr = Math.max(0, cells.slice(0, 12).findIndex((r) => r.some((h) => /fixture|type|inst/i.test(h)) && r.some((h) => /addr|dmx|patch|dimmer/i.test(h))));
  if (hr > 0) cells.splice(0, hr);
  const head = cells[0].map((h) => h.toLowerCase().replace(/[:.]+$/, '').trim());
  const iType = col(head, /^fixture$/, /^(fixture )?(type|model|profile|personality)$/, /^fixture name$/, /^(inst(rument)?|unit) ?type$/, /^inst(rument)?$/, /^fixtures$/, /fixture(?! ?(#|no|number|id))/);
  const iMan = col(head, /manufacturer|make|brand|company/);
  const iMode = col(head, /^mode$/, /mode|personality mode/);
  const iUni = col(head, /^universe$/, /^uni(verse)?\b/, /^line$/);
  const iAddr = col(head, /^address$/, /^(dmx )?(start )?address$/, /^dmx$/, /^patch$/, /addr/, /^dimmer$/);
  const iFid = col(head, /^fixture ?(number|no|#|id)$/, /^(fid|number|no|#|user number|channel|chan|ch|unit ?#|id)$/);
  const iLeg = col(head, /^legend$/, /^(label|name|short name|purpose|position|location)$/);
  const iCh = col(head, /^(channels|footprint|ch|dmx footprint)$/);
  if (iType < 0 || iAddr < 0) return { error: 'Couldn\'t find the fixture and address columns — the first row should name the columns (Fixture, Mode, Universe, Address…)' };
  const rows: PatchRow[] = []; let skipped = 0;
  for (const r of cells.slice(1)) {
    const type = r[iType] || ''; let addrText = r[iAddr] || ''; let uni = iUni >= 0 ? Number(r[iUni]) : NaN;
    // "2.88", "2/88" or "2:88" in the address column means universe 2, address 88.
    const both = addrText.match(/^(\d+)\s*[./:-]\s*(\d+)$/);
    if (both) { uni = Number(both[1]); addrText = both[2]; }
    const address = Number(addrText);
    if (!type || !(address >= 1 && address <= 512)) { skipped++; continue; }
    const mode = iMode >= 0 ? r[iMode] || '' : '';
    const chCol = iCh >= 0 ? Number(r[iCh]) : NaN;
    rows.push({
      fid: iFid >= 0 && Number(r[iFid]) > 0 ? Number(r[iFid]) : null, type, manufacturer: iMan >= 0 ? r[iMan] || '' : '', mode,
      channels: chCol > 0 ? chCol : channelsInMode(mode, type), universe: uni >= 1 ? Math.floor(uni) : 1, address, legend: iLeg >= 0 ? r[iLeg] || '' : '',
    });
  }
  if (!rows.length) return { error: 'No rows with a fixture and a DMX address (1–512)' };
  return { rows, skipped };
}

// ---------- matching ----------

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const squash = (s: string) => norm(s).replace(/ /g, '');
const tokens = (s: string) => new Set(norm(s).split(' ').filter((t) => t.length > 0));
/** Brand names that mean the same company. */
const brandAlias: Record<string, string[]> = { prolight: ['equinox', 'prolight concepts'], chauvet: ['chauvet dj', 'chauvet professional'], martin: ['martin professional'], ledj: ['prolight'], adj: ['american dj'], 'american dj': ['adj'], robe: ['robe lighting'] };

function brandScore(csv: string, p: Profile) {
  if (!csv) return 0.5;
  const a = squash(csv), b = squash(p.manufacturer);
  if (!a) return 0.5;
  if (a === b) return 1;
  if (b.startsWith(a) || a.startsWith(b)) return 0.9;
  if ((brandAlias[norm(csv)] || []).some((x) => squash(x) === b || b.startsWith(squash(x)))) return 0.8;
  return 0;
}
function nameScore(csv: string, p: Profile) {
  const a = squash(csv), names = [p.name, p.shortName, `${p.manufacturer} ${p.name}`];
  let best = 0;
  for (const n of names) {
    const b = squash(n); if (!b) continue;
    if (a === b) return 1;
    if (a.length > 4 && b.length > 4 && (a.includes(b) || b.includes(a))) best = Math.max(best, 0.75 + 0.2 * Math.min(a.length, b.length) / Math.max(a.length, b.length));
    const ta = tokens(csv), tb = tokens(n); let both = 0; for (const t of ta) if (tb.has(t)) both++;
    const j = both / Math.max(1, new Set([...ta, ...tb]).size);
    best = Math.max(best, j * 0.9);
  }
  return best;
}
function modeFor(p: Profile, channels: number | null, modeName: string): { modeIndex: number; ok: boolean } {
  const len = (i: number) => p.modes[i].channelNames?.length || p.modes[i].channels;
  const byName = p.modes.findIndex((m) => squash(m.name) === squash(modeName) || squash(m.shortName) === squash(modeName));
  if (byName >= 0 && (channels == null || len(byName) === channels)) return { modeIndex: byName, ok: true };
  if (channels != null) { const i = p.modes.findIndex((_, k) => len(k) === channels); if (i >= 0) return { modeIndex: i, ok: true }; }
  return { modeIndex: byName >= 0 ? byName : 0, ok: channels == null };
}

/** A plain stand-in for a fixture type that isn't in the library: the right number of channels, so the addresses are kept. */
export function placeholderProfile(t: { type: string; manufacturer: string; mode: string; channels: number | null }): Profile {
  const n = Math.max(1, t.channels || 1);
  const names = /haze|fog|smoke/i.test(t.type) ? ['Haze', 'Fan', ...Array.from({ length: Math.max(0, n - 2) }, (_, i) => `Channel ${i + 3}`)].slice(0, n)
    : /dimmer/i.test(t.type) && n === 1 ? ['Dimmer'] : Array.from({ length: n }, (_, i) => `Channel ${i + 1}`);
  return {
    manufacturer: t.manufacturer || 'Imported', manufacturerKey: 'custom', fixtureKey: `import-${squash(t.manufacturer)}-${squash(t.type)}-${n}`,
    name: t.type, shortName: t.type, categories: /haze|fog|smoke/i.test(t.type) ? ['Smoke', 'Hazer'] : ['Other'], source: 'Custom',
    modes: [{ name: t.mode || `${n} channel`, shortName: t.mode || `${n}ch`, channels: n, channelNames: names }], channels: names,
  };
}

/** Groups the rows into fixture types and finds the best profile for each. */
export function matchTypes(rows: PatchRow[], library: Profile[]): TypeMatch[] {
  const types = new Map<string, TypeMatch>();
  for (const r of rows) {
    const key = `${squash(r.manufacturer)}|${squash(r.type)}|${squash(r.mode)}|${r.channels ?? ''}`;
    const t = types.get(key);
    if (t) { t.count++; continue; }
    types.set(key, { key, type: r.type, manufacturer: r.manufacturer, mode: r.mode, channels: r.channels, count: 1, profile: null, modeIndex: 0, score: 0, suggestions: [] });
  }
  for (const t of types.values()) {
    const scored: { profile: Profile; modeIndex: number; score: number }[] = [];
    for (const p of library) {
      if (!p.modes?.length) continue;
      const b = brandScore(t.manufacturer, p); if (b === 0 && t.manufacturer && !/generic/i.test(t.manufacturer)) continue;
      const n = nameScore(t.type, p); if (n < 0.45) continue;
      const m = modeFor(p, t.channels, t.mode);
      // Avolites personalities are what a Titan export was made with: prefer them when it's a tie.
      const score = n * 0.7 + b * 0.2 + (m.ok ? 0.1 : -0.3) + (p.source === 'Avolites' ? 0.02 : 0);
      scored.push({ profile: p, modeIndex: m.modeIndex, score });
    }
    // A generic dimmer: Kinelight's own 1-channel dimmer.
    if (/^dimmer$/i.test(t.type.trim()) || (/generic/i.test(t.manufacturer) && /dimmer/i.test(t.type))) {
      const dim = library.find((p) => p.source === 'Lumen' && p.name === 'Dimmer');
      if (dim && (t.channels == null || t.channels === 1)) scored.push({ profile: dim, modeIndex: 0, score: 0.99 });
    }
    scored.sort((a, b) => b.score - a.score);
    const seen = new Set<Profile>();
    t.suggestions = scored.filter((s) => (seen.has(s.profile) ? false : (seen.add(s.profile), true))).slice(0, 6);
    const best = t.suggestions[0];
    if (best && best.score >= 0.72) { t.profile = best.profile; t.modeIndex = best.modeIndex; t.score = best.score; }
  }
  return [...types.values()].sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

// ---------- building the rig ----------

export type ImportOptions = {
  /** 'new': a brand-new show with this rig. 'replace': keep the stage, cues and settings, swap the rig. 'add': patch alongside what's there. */
  mode: 'new' | 'replace' | 'add';
  showName: string;
  /** Output universe for the file's universe 1 (Art-Net 0 is the usual first universe; sACN shows it as 1). */
  firstOutput: number;
  /** Make a group for each legend that two or more lights share (BAR LEFT WASH…). */
  groupsByLegend: boolean;
  /** Use the file's fixture numbers. */
  keepNumbers: boolean;
};

const title = (s: string) => s.toLowerCase().replace(/(^|[\s./-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bS\.l\b/g, 'S.L').replace(/\bS\.r\b/g, 'S.R');

export function universeSpan(rows: PatchRow[]) { return [...new Set(rows.map((r) => r.universe))].sort((a, b) => a - b); }

/** Overlapping addresses in the file itself (two fixtures sharing channels). */
export function rowClashes(rows: PatchRow[], types: TypeMatch[]): number {
  const len = (r: PatchRow) => { const t = types.find((x) => x.key === `${squash(r.manufacturer)}|${squash(r.type)}|${squash(r.mode)}|${r.channels ?? ''}`); return t?.profile ? (t.profile.modes[t.modeIndex].channelNames?.length || t.profile.modes[t.modeIndex].channels) : Math.max(1, r.channels || 1); };
  let bad = 0;
  for (const u of universeSpan(rows)) {
    const list = rows.filter((r) => r.universe === u).sort((a, b) => a.address - b.address);
    for (let i = 1; i < list.length; i++) if (list[i].address <= list[i - 1].address + len(list[i - 1]) - 1) bad++;
  }
  return bad;
}

export function buildImport(show: ShowState, rows: PatchRow[], types: TypeMatch[], o: ImportOptions): { show: ShowState; added: number; placeholders: number; customProfiles: Profile[] } {
  const base: ShowState = o.mode === 'new' ? { ...emptyShow(), shows: [{ id: 1, name: o.showName || 'New show' }], universes: [] } : o.mode === 'replace' ? { ...show, fixtures: [], groups: [], universes: [] } : show;
  const typeOf = (r: PatchRow) => types.find((x) => x.key === `${squash(r.manufacturer)}|${squash(r.type)}|${squash(r.mode)}|${r.channels ?? ''}`)!;
  // Stand-ins for the types that weren't found, saved with the show as its own profiles.
  const stand = new Map<string, Profile>();
  for (const t of types) if (!t.profile) stand.set(t.key, placeholderProfile(t));
  // Universes: the file's universe N is Kinelight universe N-1, sent on output firstOutput + N-1 (keeps any already set up).
  const universes: Universe[] = [...base.universes];
  for (const n of universeSpan(rows)) if (!universes.some((u) => u.id === n - 1)) universes.push({ id: n - 1, name: `Universe ${n}`, output: o.firstOutput + n - 1, enabled: true });
  universes.sort((a, b) => a.id - b.id);
  let id = Math.max(0, ...base.fixtures.map((f) => f.id)) + 1;
  let fid = Math.max(0, ...base.fixtures.map((f) => f.fid)) + 1;
  const usedFid = new Set(base.fixtures.map((f) => f.fid));
  const perLegend = new Map<string, number>(), legendTotal = new Map<string, number>();
  for (const r of rows) if (r.legend) legendTotal.set(r.legend, (legendTotal.get(r.legend) || 0) + 1);
  const added: Fixture[] = [];
  for (const r of [...rows].sort((a, b) => (a.fid ?? 1e9) - (b.fid ?? 1e9))) {
    const t = typeOf(r);
    const profile = t.profile || stand.get(t.key)!, modeIndex = t.profile ? t.modeIndex : 0;
    const k = (perLegend.get(r.legend) || 0) + 1; perLegend.set(r.legend, k);
    const name = r.legend ? `${title(r.legend)}${(legendTotal.get(r.legend) || 0) > 1 ? ` ${k}` : ''}` : `${profile.shortName || profile.name} ${k}`;
    let number = o.keepNumbers && r.fid != null && !usedFid.has(r.fid) ? r.fid : null;
    if (number == null) { while (usedFid.has(fid)) fid++; number = fid++; }
    usedFid.add(number);
    const f = fixtureFromProfile(profile, modeIndex, { id: id++, fid: number, universe: r.universe - 1, address: r.address, name, ...(r.legend ? { group: title(r.legend) } : {}) });
    added.push(f);
  }
  const groups: Group[] = [...base.groups];
  if (o.groupsByLegend) {
    let gid = Math.max(0, ...groups.map((g) => g.id)) + 1;
    const byLegend = new Map<string, number[]>();
    for (const f of added) if (f.group) { if (!byLegend.has(f.group)) byLegend.set(f.group, []); byLegend.get(f.group)!.push(f.id); }
    for (const [name, ids] of byLegend) {
      if (ids.length < 2) continue; // one light on its own doesn't need a group
      const g = groups.find((x) => x.name === name);
      if (g) g.fixtureIds = [...g.fixtureIds, ...ids];
      else groups.push({ id: gid++, name, color: groupColors[(gid - 2) % groupColors.length], fixtureIds: ids, master: 1 });
    }
  }
  const customProfiles = [...base.customProfiles, ...[...stand.values()].filter((p) => !base.customProfiles.some((c) => c.fixtureKey === p.fixtureKey))];
  return { show: { ...base, fixtures: [...base.fixtures, ...added], universes, groups, customProfiles }, added: added.length, placeholders: added.filter((f) => [...stand.values()].some((p) => p.name === f.model && p.manufacturer === f.manufacturer)).length, customProfiles };
}
