'use client';
import { useSyncExternalStore } from 'react';

/**
 * Edit mode or Show mode (the switch on Shows). It is kept for the whole app, because Show mode locks the timelines
 * wherever they are: in Show mode a click on a timeline — the tracker and the pieces' strips on Shows, the show bar
 * and the timeline drawer on Control — never moves the show. (A slip of the mouse mid-show must not jump the music.)
 * Play from here, the skip keys and GO still work: those are deliberate.
 */
const KEY = 'kinelight-shows-mode';
type Mode = 'edit' | 'show';
let mode: Mode | null = null;
const listeners = new Set<() => void>();
export const showMode = {
  get(): Mode { if (mode == null) { try { mode = localStorage.getItem(KEY) === 'show' ? 'show' : 'edit'; } catch { mode = 'edit'; } } return mode; },
  set(m: Mode) { mode = m; try { localStorage.setItem(KEY, m); } catch { /* not kept */ } for (const f of [...listeners]) f(); },
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};
/** Is the app in Show mode? (Then the timelines are locked.) */
export const useShowLock = (): boolean => useSyncExternalStore(showMode.subscribe, () => showMode.get() === 'show', () => false);
/** What a locked timeline says when the mouse rests on it. */
export const LOCKED_TIP = 'Locked in Show mode, so a click can’t move the show. Switch to Edit mode on Shows (the \\ key) to move through it.';
