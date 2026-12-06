// Open and close parts of the Control page from a key (Stream Deck, MIDI, APC): each part listens for its name.
export const PANELS: { id: number; key: string; label: string }[] = [
  { id: 1, key: 'faders', label: 'Master faders' },
  { id: 2, key: 'groups', label: 'Group faders' },
  { id: 3, key: 'sfx', label: 'Smoke & FX' },
  { id: 4, key: 'house', label: 'House lights' },
  { id: 5, key: 'go', label: 'GO (Back, GO and the cue)' },
  { id: 6, key: 'cues', label: 'Cue list' },
  { id: 7, key: 'strip', label: 'The whole bottom row' },
  { id: 8, key: 'timeline', label: 'Timeline' },
];
const EVT = 'kinelight-panel';
/** Open or close a part of the Control page. */
export function togglePanel(id: number) { const p = PANELS.find((x) => x.id === id); if (p) window.dispatchEvent(new CustomEvent(EVT, { detail: p.key })); }
/** Listen for a part being opened or closed (returns the unsubscribe). */
export function onPanel(key: string, fn: () => void) { const h = (e: Event) => { if ((e as CustomEvent).detail === key) fn(); }; window.addEventListener(EVT, h); return () => window.removeEventListener(EVT, h); }
