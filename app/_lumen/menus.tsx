'use client';
/**
 * What the right-click menu offers for each kind of thing, the same wherever it's right-clicked: a group, a look, a
 * cue, a fixture — and a general menu for anywhere else.
 */
import { ClipboardPaste, Copy, CopyPlus, EyeOff, Focus, History, Lightbulb, ListOrdered, Pencil, Play, RefreshCw, Save, Search, Keyboard, Sun, SunDim, Trash2, Undo2, Redo2, X, Users, Eraser, Timer, SlidersHorizontal } from 'lucide-react';
import type { Kinelight } from './context';
import type { MenuItem } from './ContextMenu';
import { copyCues, getClip, pasteCues, setClip, type Clip } from './copyShow';
import { cueLabel } from './acts';
import { release, setIntensity } from './prog';
import type { Cue, Fixture, Group, Look } from './types';

const ask = (q: string, v: string) => { const r = window.prompt(q, v); return r == null ? null : r.trim(); };

/** Anywhere without its own menu: the things you reach for all the time. */
export function generalMenu(L: Kinelight, extra: { help: () => void; search: () => void }): MenuItem[] {
  const sel = L.selectedFixtures;
  return [
    { label: 'Undo', icon: <Undo2 size={14} />, disabled: !L.canUndo, run: L.undo },
    { label: 'Redo', icon: <Redo2 size={14} />, disabled: !L.canRedo, run: L.redo },
    'sep',
    { label: L.blind ? 'Leave blind' : 'Blind', icon: <EyeOff size={14} />, hint: 'Edit and record without the lights changing', run: () => L.setBlind(!L.blind) },
    ...(sel.length ? [
      { label: L.highlightOn ? 'Highlight off' : `Highlight ${sel.length} light${sel.length > 1 ? 's' : ''}`, icon: <Lightbulb size={14} />, run: L.toggleHighlight } as MenuItem,
      { label: 'Clear selection', icon: <X size={14} />, run: () => L.select([]) } as MenuItem,
    ] : []),
    'sep',
    { label: 'Record cue', icon: <ListOrdered size={14} />, hint: 'Q', run: () => L.cues.record() },
    { label: 'Update the live cue', icon: <RefreshCw size={14} />, hint: '⇧Q', disabled: L.cues.current == null, run: L.updateLive },
    { label: 'Looks…', icon: <Save size={14} />, hint: 'L', run: () => L.openLooks() },
    'sep',
    { label: 'Search everything', icon: <Search size={14} />, hint: '⌘K', run: extra.search },
    { label: 'Keyboard shortcuts', icon: <Keyboard size={14} />, hint: '?', run: extra.help },
  ];
}

export function groupMenu(L: Kinelight, g: Group): MenuItem[] {
  const fx = L.show.fixtures.filter((f) => g.fixtureIds.includes(f.id));
  const inSel = g.fixtureIds.length > 0 && g.fixtureIds.every((id) => L.selection.includes(id));
  return [
    { label: `Select just ${g.name}`, icon: <Users size={14} />, run: () => L.select(g.fixtureIds) },
    inSel ? { label: 'Take out of the selection', icon: <X size={14} />, run: () => L.select(L.selection.filter((id) => !g.fixtureIds.includes(id))) }
      : { label: 'Add to the selection', icon: <Users size={14} />, run: () => L.select(g.fixtureIds, 'add') },
    'sep',
    { label: 'Full', icon: <Sun size={14} />, run: () => { L.setProg((p) => setIntensity(p, fx, 1)); L.notify(`${g.name} at full`); } },
    { label: 'Out', icon: <SunDim size={14} />, run: () => { L.setProg((p) => setIntensity(p, fx, 0)); L.notify(`${g.name} out`); } },
    { label: 'Release', icon: <Eraser size={14} />, hint: 'Back to their home values', run: () => { L.setProg((p) => release(p, fx)); L.notify(`${g.name} released`); } },
    { label: 'Record a group look', icon: <Save size={14} />, hint: 'A look of just these lights as they are now', run: () => { L.select(g.fixtureIds); setTimeout(() => L.openLooks(true), 60); } },
    'sep',
    { label: 'Rename…', icon: <Pencil size={14} />, run: () => { const n = ask('Group name', g.name); if (n) L.setShow((s) => ({ ...s, groups: s.groups.map((x) => (x.id === g.id ? { ...x, name: n } : x)) })); } },
    { label: 'Duplicate group', icon: <CopyPlus size={14} />, run: () => L.setShow((s) => { const i = s.groups.findIndex((x) => x.id === g.id), groups = [...s.groups]; groups.splice(i + 1, 0, { ...g, id: Date.now(), name: `${g.name} (copy)`, fixtureIds: [...g.fixtureIds] }); return { ...s, groups }; }) },
    { label: 'Edit on the Groups page', icon: <Pencil size={14} />, run: () => L.go('groups') },
    { label: `Delete ${g.name}`, icon: <Trash2 size={14} />, danger: true, run: () => { if (window.confirm(`Delete the group “${g.name}”? The lights stay; just the group goes. You can Undo.`)) L.setShow((s) => ({ ...s, groups: s.groups.filter((x) => x.id !== g.id) })); } },
  ];
}

export function lookMenu(L: Kinelight, look: Look): MenuItem[] {
  const edit = (p: Partial<Look>) => L.setShow((s) => ({ ...s, looks: s.looks.map((x) => (x.id === look.id ? { ...x, ...p } : x)) }));
  return [
    { label: `Fire ${look.name}`, icon: <Play size={14} />, run: () => L.fireLook(look.id) },
    { label: 'Update with the lights now', icon: <RefreshCw size={14} />, hint: look.scope === 'groups' ? 'Just its groups, as they are now' : 'The whole stage as it is now', run: () => L.updateLook(look.id) },
    'sep',
    { label: 'Rename…', icon: <Pencil size={14} />, run: () => { const n = ask('Look name', look.name); if (n) edit({ name: n }); } },
    { label: `Fade time… (${look.fade ? `${look.fade}s` : 'snap'})`, icon: <Timer size={14} />, run: () => { const n = ask('Fade in seconds (0 = snap)', String(look.fade || 0)); if (n != null && n !== '' && Number.isFinite(Number(n))) edit({ fade: Math.max(0, Number(n)) }); } },
    { label: 'Duplicate look', icon: <CopyPlus size={14} />, run: () => L.setShow((s) => { const i = s.looks.findIndex((x) => x.id === look.id), looks = [...s.looks]; looks.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(look)) as Look, id: Date.now(), name: `${look.name} (copy)` }); return { ...s, looks }; }) },
    { label: `Delete ${look.name}`, icon: <Trash2 size={14} />, danger: true, run: () => { if (window.confirm(`Delete the look “${look.name}”? You can Undo.`)) { L.setShow((s) => ({ ...s, looks: s.looks.filter((x) => x.id !== look.id) })); L.notify(`${look.name} deleted`); } } },
  ];
}

/** A cue, wherever it's listed. `history` opens its History window where the page has one. */
export function cueMenu(L: Kinelight, c: Cue, history?: () => void): MenuItem[] {
  const clip = getClip(), canPaste = clip?.kind === 'cues';
  const after = (cl: Extract<Clip, { kind: 'cues' }>, say: string) => { const r = pasteCues(L.show, c.trackId ?? null, cl, c.id); L.setShow(() => r.show); L.notify(say); };
  const edit = (p: Partial<Cue>) => L.setShow((s) => ({ ...s, cues: (s.cues || []).map((x) => (x.id === c.id ? { ...x, ...p } : x)) }));
  return [
    { label: `Go to Q${c.number}`, icon: <Play size={14} />, run: () => L.cues.goTo(c.id) },
    { label: 'Update with the lights now', icon: <RefreshCw size={14} />, hint: 'The old version is kept in its History', run: () => L.cues.record(c.id) },
    ...(history ? [{ label: 'History and compare…', icon: <History size={14} />, run: history } as MenuItem] : []),
    'sep',
    { label: 'Rename…', icon: <Pencil size={14} />, run: () => { const n = ask(`Name for ${cueLabel(c, L.show)}`, c.name); if (n != null) edit({ name: n }); } },
    { label: `Fade time… (${c.fade}s)`, icon: <Timer size={14} />, run: () => { const n = ask('Fade in seconds', String(c.fade)); if (n != null && n !== '' && Number.isFinite(Number(n))) edit({ fade: Math.max(0, Number(n)) }); } },
    'sep',
    { label: 'Duplicate cue', icon: <CopyPlus size={14} />, hint: 'A copy straight after it — the cues after it move up a number', run: () => after(copyCues([c]) as Extract<Clip, { kind: 'cues' }>, `Duplicated Q${c.number}`) },
    { label: 'Copy cue', icon: <Copy size={14} />, run: () => { setClip(copyCues([c])); L.notify(`Copied Q${c.number} — right-click another cue (or a piece on the Shows page) and Paste`); } },
    { label: canPaste ? `Paste ${clip!.name} after this` : 'Paste', icon: <ClipboardPaste size={14} />, disabled: !canPaste, run: () => after(clip as Extract<Clip, { kind: 'cues' }>, `Pasted ${clip!.name} after Q${c.number}`) },
    'sep',
    { label: `Delete Q${c.number}`, icon: <Trash2 size={14} />, danger: true, run: () => { L.setShow((s) => ({ ...s, cues: (s.cues || []).filter((x) => x.id !== c.id) })); L.notify(`Q${c.number} deleted — Undo brings it back`); } },
  ];
}

/** A fixture (patch list, stage). */
export function fixtureMenu(L: Kinelight, f: Fixture): MenuItem[] {
  const picked = L.selection.includes(f.id), many = picked && L.selection.length > 1;
  const them = many ? L.selectedFixtures : [f];
  const who = many ? `${them.length} lights` : f.name;
  return [
    { label: 'Open fixture…', icon: <SlidersHorizontal size={14} />, hint: 'Its channels, flips and details', run: () => L.openFixture(f.id) },
    'sep',
    { label: `Select just ${f.name}`, icon: <Focus size={14} />, run: () => L.select([f.id]) },
    picked ? { label: 'Take out of the selection', icon: <X size={14} />, run: () => L.select([f.id], 'toggle') } : { label: 'Add to the selection', icon: <Focus size={14} />, run: () => L.select([f.id], 'add') },
    'sep',
    { label: `Find ${who} (highlight)`, icon: <Lightbulb size={14} />, run: () => { if (!many) L.select([f.id]); setTimeout(() => L.toggleHighlight(), 60); } },
    { label: `${who} full`, icon: <Sun size={14} />, run: () => L.setProg((p) => setIntensity(p, them, 1)) },
    { label: `${who} out`, icon: <SunDim size={14} />, run: () => L.setProg((p) => setIntensity(p, them, 0)) },
    { label: `Release ${who}`, icon: <Eraser size={14} />, run: () => L.setProg((p) => release(p, them)) },
    'sep',
    { label: 'Show on the Fixtures page', icon: <Pencil size={14} />, run: () => { L.select([f.id]); L.go('patch'); } },
  ];
}

/** GO and the live / next lines on Control. */
export function goMenu(L: Kinelight): MenuItem[] {
  const { list, current } = L.cues, i = list.findIndex((c) => c.id === current), next = list[i + 1];
  return [
    { label: next ? `GO — Q${next.number}${next.name ? ' ' + next.name : ''}` : 'GO', icon: <Play size={14} />, hint: 'Space', disabled: !next, run: L.cues.go },
    { label: 'Back', hint: '⇧Space', run: L.cues.back },
    { label: 'Go to cue number…', hint: 'J', run: L.jumpToCue },
    { label: 'Stop follows', hint: 'Cues waiting to go by themselves stay put', run: () => { L.cues.stop(); L.notify('Follows stopped — press GO to carry on'); } },
    'sep',
    { label: 'Update the live cue', icon: <RefreshCw size={14} />, hint: '⇧Q', disabled: current == null, run: L.updateLive },
    { label: 'Record a new cue', icon: <ListOrdered size={14} />, hint: 'Q', run: () => L.cues.record() },
    'sep',
    { label: 'Reset the show clock', icon: <Timer size={14} />, disabled: L.showClock.start == null, run: L.showClock.reset },
    { label: 'Open in Shows', run: () => L.go('cues') },
  ];
}

/** The Blackout button. */
export function blackoutMenu(L: Kinelight): MenuItem[] {
  const fade = (secs: number, on: boolean) => { L.engine.setBlackoutFade(secs); L.setBlackout(on); };
  return L.blackout ? [
    { label: 'Lights back now', run: () => fade(0, false) },
    { label: 'Lights back over 3 s', run: () => fade(3, false) },
    { label: 'Lights back over 10 s', run: () => fade(10, false) },
  ] : [
    { label: 'Blackout now', hint: 'B', run: () => fade(0, true) },
    { label: 'Blackout over 3 s', run: () => fade(3, true) },
    { label: 'Blackout over 10 s', run: () => fade(10, true) },
  ];
}

/** The grand master fader. */
export function masterMenu(L: Kinelight): MenuItem[] {
  const set = (v: number) => L.setShow((s) => ({ ...s, grandMaster: v }));
  return [
    { label: 'Full', icon: <Sun size={14} />, run: () => set(1) },
    { label: 'Half', run: () => set(0.5) },
    { label: 'Out', icon: <SunDim size={14} />, run: () => set(0) },
  ];
}
