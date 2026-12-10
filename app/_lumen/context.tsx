'use client';
import { createContext, useContext, useEffect, useRef } from 'react';
import type { AudioSettings } from './audio';
import type { Engine } from './engine';
import type { BridgeStatus, Effect, Fixture, NetworkForm, Profile, Programmer, ShowState, Tempo, Cue, BuskMasters } from './types';

export type ViewKey = 'start' | 'control' | 'busk' | 'cues' | 'bottle' | 'cuelist' | 'media' | 'videomap' | 'stage' | 'patch' | 'inuse' | 'library' | 'groups' | 'looks' | 'sfx' | 'house' | 'tracking' | 'network' | 'monitor' | 'disk' | 'settings' | 'account' | 'midi' | 'mixer';

export type Kinelight = {
  show: ShowState;
  setShow: (fn: (s: ShowState) => ShowState) => void;
  prog: Programmer;
  setProg: (fn: (p: Programmer) => Programmer) => void;
  /** Something has been set by hand in the programmer (on top of the cues). */
  progDirty: boolean;
  /** Clear: throw away the programmer's hand changes (back to what the cues are running) and deselect. */
  clearProgrammer: () => void;
  /** Like setProg, but fades there over the preset fade time (used by palette, swatch and level buttons). */
  fadeProg: (fn: (p: Programmer) => Programmer) => void;
  /** Seconds that clicking a saved preset fades over (0 = snap). */
  presetFade: number;
  setPresetFade: (s: number) => void;
  selection: number[];
  selectedFixtures: Fixture[];
  select: (ids: number[], mode?: 'replace' | 'add' | 'toggle') => void;
  engine: Engine;
  /** What the stage view draws: the live engine, or in Blind the blind one (the lights don't change). */
  stageEngine: Engine;
  /** Blind: edit and record without the lights changing. */
  blind: boolean; setBlind: (on: boolean) => void;
  /** Put the current lights into a look (U in the looks pop-up). */
  updateLook: (id: number) => void;
  /** Put what's changed back into the live cue (⇧Q). */
  updateLive: () => void;
  /** Next (1) / previous (-1) light; 0 forgets the stepping list. */
  stepLight: (dir: 1 | -1 | 0) => void;
  /** Odd / even / thirds / halves of the selection. */
  selectPattern: (kind: import('./spread').Pattern) => void;
  /** The page on screen adds items to the empty-space menu (use usePageMenu). */
  setPageMenu: (fn: (() => import('./ContextMenu').MenuItem[]) | null) => void;
  /** Open a light's Fixture window (channels, flips, details). */
  openFixture: (id: number) => void;
  /** Open the right-click menu at the mouse with these items (call from onContextMenu). */
  openMenu: (e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation?: () => void; target?: EventTarget | null }, title: string, items: import('./ContextMenu').MenuItem[]) => void;
  profiles: Profile[];
  allProfiles: Profile[];
  setProfiles: (p: Profile[]) => void;
  notify: (message: string) => void;
  /** Undo / redo for the show. */
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean;
  /** Highlight: selected lights at full open white (U), and back again. */
  highlightOn: boolean; toggleHighlight: () => void;
  /** Ask for a cue number and go to it (J). */
  jumpToCue: () => void;
  /** When the show clock started (the first GO), or null. */
  showClock: { start: number | null; reset: () => void };
  /** Light or dark mode for the whole app. */
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  go: (view: ViewKey) => void;
  view: ViewKey;
  blackout: boolean;
  setBlackout: (b: boolean) => void;
  effects: Effect[];
  setEffects: (fn: (e: Effect[]) => Effect[]) => void;
  status: BridgeStatus | null;
  outputOnline: boolean;
  networkForm: NetworkForm;
  setNetworkForm: (n: NetworkForm) => void;
  saveNetwork: () => void;
  refreshStatus: () => void;
  history: { ping: number | null; frames: number; time: number }[];
  bridgeBase: () => string;
  stageMode: 'plan' | '3d';
  setStageMode: (m: 'plan' | '3d') => void;
  openPatch: (profile: Profile, preset?: { quantity?: number; universe?: number; address?: number }) => void;
  openProfileBuilder: (profile?: Profile | null) => void;
  fireLook: (id: number) => void;
  /** Busking: its own programmer and effects, and the Busk fader that crossfades the stage from the cues to it. */
  busk: { on: boolean; fade: number; setOn: (on: boolean) => void; setFade: (s: number) => void; setLevel: (v: number, done: boolean) => void; prog: Programmer; setProg: (fn: (p: Programmer) => Programmer) => void; effects: Effect[]; setEffects: (fn: (e: Effect[]) => Effect[]) => void; masters: BuskMasters; setMasters: (fn: (m: BuskMasters) => BuskMasters) => void; /** Lights touched on the Busk page are on stage (taken from the cues). */ taken: boolean; /** The busk has the lights: the Busk page is open here or on the iPad (otherwise Control does). */ live: boolean; /** The iPad says which view it's on. */ remoteView: (v: string) => void; /** What touching a Busk control does: take just those lights, busk the whole stage, or nothing until the fader goes up. */ touch: 'lights' | 'stage' | 'off'; setTouch: (m: 'lights' | 'stage' | 'off') => void };
  /** Record a look from the selected lights (or every light), like the L key. */
  /** Record a look (the selection, or everything), with this name if given. */
  recordLook: (name?: string, kind?: 'stage' | 'groups') => void;
  /** Open the looks pop-up (L), or go straight to naming a new look. */
  openLooks: (record?: boolean) => void;
  /** Flash a group: full while `on`; let go, it comes back to the level the show has — over `fadeOut` seconds, if given. */
  flash: (groupId: number, on: boolean, fadeOut?: number) => void;
  /** The same for a set of lights (`key`: whose flash it is). */
  flashLights: (key: string, fixtureIds: number[], on: boolean, fadeOut?: number) => void;
  /** Strobe a set of lights while `on`: between full and dark, `rate` times a second; let go, straight back to the show's level. */
  strobeLights: (key: string, fixtureIds: number[], on: boolean, rate?: number) => void;
  tempo: Tempo;
  setBpm: (bpm: number) => void;
  tap: () => void;
  cues: { list: Cue[]; current: number | null; go: () => void; back: () => void; /** Delete every cue in this show (Undo brings them back). */ clearAll: () => void; goTo: (id: number) => void; record: (replaceId?: number, songId?: number | null, at?: number) => void; stop: () => void; song: number | null; setSong: (id: number | null) => void; run: { id: number; at: number; delay: number; fade: number; follow: number | null; nextId: number | null; /** Seconds from this GO until the next cue goes. */ due: number; /** The next cue's own delay before its lights move. */ nextDelay: number } | null };
  audio: { settings: AudioSettings; setSettings: (p: Partial<AudioSettings>) => void; listening: boolean; toggle: () => void };
  /** Running-order steps between pieces: audio playback, video and house changes. */
  steps: { /** The running order as numbered lines, and the line the show is on (-1 = not started). */ lines: import('./runningOrder').RunLine[]; pos: number; /** When each line last ran (Date.now()). */ ranAt: Record<number, number>; /** When each line really went, on the wall clock (the GO marks on the show timeline). */ goneAt: Record<number, number>; /** Run a step as if the show had got there (follows carry on from it). */ run: (lx: import('./types').LxChange) => void; /** Run a piece from its first cue. */ runPiece: (trackId: number) => void; /** Back to the top of the show. */ toTop: () => void; /** One line back, live. */ back: () => void; /** Move what's standing by up / down a line (nothing runs). */ standby: (d: -1 | 1) => void; /** After a panic: fade the lights back up. */ lightsBack: () => void; /** Skip within what's running (0..1 of its length). */ seek: (frac: number) => void; /** Pause / carry on everything moving by itself. */ pause: () => void; paused: boolean; /** Stop everything where it is. */ escape: () => void; /** Clear: back up the show, reset what's run, deselect everything. */ clear: () => void; /** The whole show as one timeline (run, running, following on), for skipping across lines. */ timeline: () => import('./runningOrder').ProjItem[]; /** Skip to that moment of the show (Date.now() ms), across lines. */ seekShow: (at: number) => void; /** Every GO with its time (the show timeline). */ goLog: { at: number; n: number; label: string; color?: string; len?: number }[]; clearGoLog: () => void; /** While paused: when it was paused (the show's clock stands still there). */ pausedAt: { wall: number; perf: number } | null; /** The timer window showing (Mac), for the remotes. */ timerPop: { label: string; startAt: number; endAt: number } | null; /** Stop a step that's playing (its id) — or, with none, everything the running order is playing. */ stop: (id?: number) => void; /** The step in the main player. */ playing: number | null; /** Sound clips playing alongside, in players of their own (step ids). */ alongside: number[]; /** What the running order is doing (GO panel, progress fills). */ ro: import('./runningOrder').RoRun | null; /** What the next GO will do: in words, its line number, and which step / piece / cue it is. */ next: () => { label: string; n?: number; lx?: number; piece?: number | null; cue?: number } };
  sfx: { armed: boolean; armedAt: number; armedIds: number[]; firingIds: number[]; setArmed: (on: boolean) => void; toggleDevice: (id: number) => void; fire: (id: number, on: boolean) => void; /** Fire one channel (circuit) of a device. */ fireCh: (id: number, ch: number, on: boolean) => void };
};

export const LumenContext = createContext<Kinelight | null>(null);
export function useLumen(): Kinelight {
  const v = useContext(LumenContext);
  if (!v) throw new Error('Lumen context missing');
  return v;
}

/** A page's own items for the top of the empty-space right-click menu (built when the menu opens). */
export function usePageMenu(build: () => import('./ContextMenu').MenuItem[]) {
  const L = useLumen();
  const ref = useRef(build);
  useEffect(() => { ref.current = build; });
  useEffect(() => { L.setPageMenu(() => ref.current()); return () => L.setPageMenu(null); }, [L.setPageMenu]); // eslint-disable-line react-hooks/exhaustive-deps
}
