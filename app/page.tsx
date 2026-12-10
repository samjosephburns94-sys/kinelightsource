'use client';
import { setFxShow } from './_lumen/videoFx';
import { appAudio, runScene } from './_lumen/appAudio';
import { applySavedZoom } from './_lumen/zoom';
import { replayMidi } from './_lumen/midiRec';
import { later, cancel, freezeTimers, thawTimers } from './_lumen/pauseClock';
import { ChevronDown, Wine, Sparkles, SlidersVertical, Gamepad2, ListChecks, Layers, MonitorPlay, Contrast, History as HistoryIcon, Clapperboard, HardDrive, Activity, LampCeiling, Box, Boxes, Camera, CircleUserRound, Grid2x2, Command, Lock, Redo2, Undo2, Eye, EyeOff, Flame, Keyboard, Library, ListOrdered, Power, Radar, Settings, SlidersHorizontal, Users, Zap } from 'lucide-react';
import GetStarted from './_lumen/GetStarted';
import SecondScreen from './_lumen/SecondScreen';
import { watchKeyHints } from './_lumen/keyHints';
import { useRemoteLink } from './_lumen/remoteLink';
import { PeerBanner, usePeerLink } from './_lumen/peerLink';
import PermissionsSetup from './_lumen/PermissionsSetup';
import { useMidi } from './_lumen/midi';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import CommandPalette from './_lumen/CommandPalette';
import { LumenContext, type Kinelight, type ViewKey } from './_lumen/context';
import ControlPage from './_lumen/ControlPage';
import { Engine, baseValues, channelGroups, fadeLength, type FadeSplit } from './_lumen/engine';
import GroupsPage from './_lumen/GroupsPage';
import LibraryPage from './_lumen/LibraryPage';
import FixturesInUsePage from './_lumen/FixturesInUsePage';
import LooksPage from './_lumen/LooksPage';
import PatchDialog from './_lumen/PatchDialog';
import PatchPage from './_lumen/PatchPage';
import ProfileBuilder from './_lumen/ProfileBuilder';
import { captureLook, effectsAfter, groupsCovered, lookToPlay } from './_lumen/looks';
import { resolveRefs } from './_lumen/palettes';
import { editFixtures, getIntensity, getPanTilt, openShutter, release, setColor, setIntensity } from './_lumen/prog';
import { caps, fixtureRoles } from './_lumen/roles';
import { fixturePosition } from './_lumen/geometry';
import ShortcutsHelp from './_lumen/ShortcutsHelp';
import CuesPage, { CueListPage } from './_lumen/CuesPage';
import LivePreview from './_lumen/LivePreview';
import { calibrationStage, defaultTracking, followTargets, followedPeople, stageCornersStale } from './_lumen/followspots';
import { tracker } from './_lumen/tracking';
import { takeLookPhotoSoon } from './_lumen/lookPhoto';
import { fadeKindsOf, fadeStore } from './_lumen/fadeKinds';
import { levelStore, type TrackLevel } from './_lumen/trackLevel';
import TrackingPage, { startRehearsalTracking } from './_lumen/TrackingPage';
import { activeProduction, findTrack, mapTracks, orderedCues, repairRunningOrder } from './_lumen/acts';
import { player, type ShowPlayer } from './_lumen/player';
import { playStep, side, stepPlayer } from './_lumen/stepSound';
import { smpte } from './_lumen/timeline';
import SfxPage from './_lumen/SfxPage';
import HousePage from './_lumen/HousePage';
import BottleShowsPage, { openBottleScreen } from './_lumen/BottleShowsPage';
import BottleScreen from './_lumen/BottleScreen';
import { askBottlePage, bottleMenuAction, mmss as bottleMmss, useBottleAlert, useBottleRunner } from './_lumen/bottle';
import DiskPage from './_lumen/DiskPage';
import MediaPage from './_lumen/MediaPage';
import { useAutosave, useMediaSync } from './_lumen/diskStore';
import HistoryPanel from './_lumen/HistoryPanel';
import { ago, describeChange, meaningful, type HistoryEntry } from './_lumen/history';
import { houseGo, housePreset, lxAutoHouse } from './_lumen/house';
import { clockAt, fadeSecs, fadeTargetLine, followsFromStart, followTarget, lxLen, mmss, offsetAt, pieceLastLine, playsAt, roColor, roVars, runList, showTimeline, spotifySecs, stepLabel, timerSecs, type ProjItem, type RoRun } from './_lumen/runningOrder';
import BuskPage from './_lumen/BuskPage';
import FixLayouts, { hasNoLayout } from './_lumen/FixLayouts';
import { licence } from './_lumen/licence';
import { AUTO_DISARM_MS, eventChannels, sfxConfig } from './_lumen/sfx';
import { defaultAudio, foldBpm, follower, loadAudioSettings, saveAudioSettings, type AudioSettings } from './_lumen/audio';
import StagePage from './_lumen/StagePage';
import TempoWidget from './_lumen/TempoWidget';
import { builtInProfiles, demoShow, fixShutterLevels, fixPulseShutters, emptyShow, groupColors, hasSavedShow, loadProgrammer, loadShow, normaliseShow, primeShowFromDb, PROGRAMMER_KEY, RANGES_V, refreshFromLibrary, saveShowJson } from './_lumen/store';
import { parseShowFile } from './_lumen/showFile';
import { outputs } from './_lumen/outputs';
import { rampLevel } from './_lumen/pictureFade';
import { faded } from './_lumen/soundFade';
import { calls } from './_lumen/calls';
import { wallFade, wallTo } from './_lumen/wallFade';
import { deck } from './_lumen/deck';
import LooksPicker from './_lumen/LooksPicker';
import MidiPage from './_lumen/MidiPage';
import MixerPage from './_lumen/MixerPage';
import { Look3dMaker } from './_lumen/look3d';
import { changedFixtures, pick, trackedState, withHistory } from './_lumen/cueTrack';
import { patternNames, pickPattern, type Pattern } from './_lumen/spread';
import ContextMenu, { type MenuAt, type MenuItem } from './_lumen/ContextMenu';
import RecordCuePop from './_lumen/RecordCuePop';
import { beatStore } from './_lumen/beats';
import { insertNumbers, pieceCues, withNumbers } from './_lumen/cueNumbers';
import { generalMenu } from './_lumen/menus';
import FixtureWindow from './_lumen/FixtureWindow';
import VideoMapPage from './_lumen/VideoMapPage';
import { videoMapper } from './_lumen/videoMap';
import { look } from './_lumen/look';
import { hexToRgb } from './_lumen/roles';
import { backupAllMedia, warmMedia } from './_lumen/media';
import { loadAnalysis, saveAnalysis, setAnalysisSaver } from './_lumen/rehearsal';
import { NetworkPage, SettingsPage } from './_lumen/SystemPages';
import NetworkMonitor from './_lumen/NetworkMonitor';
import SignInGate from './_lumen/SignInGate';
import Locked, { useCan } from './_lumen/Locked';
import AccountPage from './_lumen/AccountPage';
import type { BridgeStatus, BuskMasters, Cue, Effect, Fixture, LxChange, Look, NetworkForm, Profile, Programmer, ShowState, Track, Vec3 } from './_lumen/types';
import { defaultMasters, fxCategory, fxLayer } from './_lumen/effects';
import { buskPresets, takeOver } from './_lumen/busk';

const defaultNetwork: NetworkForm = { interfaceIp: '', targetIp: '2.255.255.255', fps: 40, enabled: true, protocol: 'artnet', addressFamily: '2', subnet: '255.0.0.0', port: 6454, autoTarget: false };
/**
 * A fade UP waits for its picture. While the video that has only just been loaded isn't playing yet — or isn't up on
 * the screen output yet — the fade holds (for a few seconds at most), so the picture comes up from black instead of
 * the fade running over an empty screen and the picture popping in at the end of it.
 */
const PICTURE_WAIT_MS = 6000;
function pictureWait(up: boolean, trackId: number | undefined): () => boolean {
  let waiting = up;
  return () => {
    if (waiting && !(player.track?.id === trackId && performance.now() - player.loadedAt < PICTURE_WAIT_MS && (!player.playing || (outputs.screenOpen && !outputs.showing)))) waiting = false;
    return waiting;
  };
}
/** Which fade each sound's player is on (a newer fade on the same one takes over from the one before). */
const soundFades = new WeakMap<HTMLMediaElement, number>();
/**
 * Fade a player's sound to a level over a time (held while `paused` says so), stopping it at silence if asked.
 * False if there is nothing in that player to fade.
 */
function soundFade(P: ShowPlayer, to: number, secs: number, stop: boolean, paused: () => boolean): boolean {
  const el = P.media as HTMLMediaElement | null;
  if (!el) {
    // Still opening its file — a Fade that follows straight on from the Q it fades. The fade starts as soon as there
    // is something to fade (within a few seconds), instead of saying that Q isn't playing.
    const tid = P.track?.id; if (tid == null || !P.loading) return false;
    let n = 0;
    const t = window.setInterval(() => { if (P.track?.id !== tid || ++n > 100) { window.clearInterval(t); return; } if (P.media) { window.clearInterval(t); soundFade(P, to, secs, stop, paused); } }, 50);
    return true;
  }
  const id = (soundFades.get(el) ?? 0) + 1; soundFades.set(el, id);
  // (The fade moves the sound's fade level, which multiplies with its own level in the show and the output's: "to
  // 100%" is the level the sound is set to.)
  rampLevel({
    from: faded.of(el), to, secs, paused, live: () => soundFades.get(el) === id && P.media === el,
    set: (v) => faded.set(el, v),
    done: () => { if (!(stop && to <= 0)) return; if (P === player) stopLoaded(el); else { const sid = side.idOf(P); if (sid != null) { stoppedSteps.add(sid); side.stop(sid); } } },
  });
  return true;
}
/**
 * Running-order clips (by step id) that have been stopped — by their Stop button, a Fade that ends "then stop", Panic
 * or Clear — since their line last ran. Skipping about in the show never starts one of these again by itself: a
 * looping video counts as "still going" on the show's timeline until something else takes the screen, and without
 * this a skip after it had been faded out and stopped would quietly start it again.
 */
const stoppedSteps = new Set<number>();
/** "…then stop it", for what's in the main player: a running-order clip is taken right out (nothing of it stays loaded, or on the screen); a piece is paused where it is, with its volume put back. */
function stopLoaded(el?: HTMLMediaElement | null) { if (player.track && player.track.id < 0) { stoppedSteps.add(-player.track.id); player.eject(); } else { player.pause(); if (el) faded.set(el, 1); } }

function bridgeBase() { return typeof window === 'undefined' ? 'http://127.0.0.1:8787' : `http://${window.location.hostname || '127.0.0.1'}:8787`; }

// One output engine for the whole app (module scope so it survives re-renders).
const engine = new Engine();
/** Blind: a second engine that only draws the stage (never sends to the lights), running the blind programmer. */
const blindEngine = new Engine();
if (typeof window !== 'undefined') (window as unknown as { lumenEngine: Engine }).lumenEngine = engine;

const nav: [ViewKey, string, typeof Box][] = [
  ['control', 'Control', SlidersHorizontal], ['busk', 'Busk', Grid2x2], ['cues', 'Shows', ListOrdered], ['cuelist', 'Cues', ListChecks], ['media', 'Media', Clapperboard], ['looks', 'Looks', Eye], ['stage', 'Stage', Box],
  ['patch', 'Fixtures', Boxes], ['inuse', 'Fixtures in use', Layers], ['library', 'Library', Library], ['groups', 'Groups', Users],
  ['mixer', 'Sound mixer', SlidersVertical], ['midi', 'MIDI & controllers', Gamepad2],
  ['videomap', 'Video mapping', MonitorPlay], ['sfx', 'Pyro & SFX', Flame], ['house', 'House lights', LampCeiling], ['tracking', 'Camera tracking', Camera],
  ['network', 'Output', Activity], ['monitor', 'Network', Radar], ['disk', 'Disk', HardDrive], ['settings', 'Settings', Settings],
  // Last here so the ⌥1–0 screen keys stay as they were; on the side bar it sits under Shows.
  ['bottle', 'Bottle shows', Wine],
];
/** The side bar: the main screens on their own, the rest in groups that open underneath (one at a time). */
type RailGroup = { group: string; label: string; icon: typeof Box; items: ViewKey[] };
const railGroups: RailGroup[] = [
  { group: 'patch', label: 'Patch', icon: Boxes, items: ['patch', 'inuse', 'library', 'groups'] },
  { group: 'extras', label: 'Extras', icon: Sparkles, items: ['videomap', 'sfx', 'house', 'tracking'] },
  { group: 'net', label: 'Network', icon: Radar, items: ['network', 'monitor'] },
];
const railOrder: (ViewKey | RailGroup)[] = ['control', 'busk', 'cues', 'bottle', 'cuelist', 'media', 'looks', 'stage', railGroups[0], 'mixer', 'midi', railGroups[1], railGroups[2], 'disk', 'settings'];

/** The keys that work on each screen (shown under the top bar while Shortcuts is on). */
const everywhere: [string, string][] = [['Space', 'GO'], ['⇧Space', 'Back'], ['J', 'Go to cue number'], ['B', 'Blackout'], ['Q / ⇧Q', 'Record / update cue'], ['⌘Z / ⇧⌘Z', 'Undo / redo'], ['L', 'Looks (R records)'], ['T', 'Tap tempo'], ['P', 'Play / pause track'], ['⌥1–0', 'Screens'], ['⌘K', 'Search'], ['Right-click', 'Menu for what you click'], ['?', 'All keys']];
const onScreen: Partial<Record<ViewKey, [string, string][]>> = {
  control: [['1–9', 'Select group'], ['⌘A', 'Select all'], ['⌘G', 'Group from selection'], ['U', 'Highlight'], ['N / ⇧N', 'Next / previous light'], ['Right-drag', 'Point the lights'], ['Middle-drag', 'Pan the view'], ['⌘C / ⌘V', 'Copy / paste settings'], ['F / H / O', 'Full / half / out'], ['← → ↑ ↓', 'Nudge pan / tilt'], ['Delete', 'Release'], ['Esc', 'Clear selection'], ['R', 'REC on the track'], [', .', 'Nudge the track']],
  stage: [['1–9', 'Select group'], ['⌘A', 'Select all'], ['Delete ×2', 'Take off the stage'], ['Esc', 'Clear selection']],
  patch: [['Delete ×2', 'Delete fixtures'], ['Esc', 'Clear selection']],
  cues: [['R', 'REC on the track'], [', .', 'Nudge the track'], ['Home', 'Track to the start']],
  sfx: [['B', 'Blackout (pyro stays safe)']],
};
/** Short names for the side bar, where space is tight. */
const railLabel: Partial<Record<ViewKey, string>> = { bottle: 'Bottles', midi: 'MIDI', mixer: 'Mixer', inuse: 'In use', tracking: 'Tracking', house: 'House', videomap: 'Video map', sfx: 'Pyro & SFX', network: 'Output', monitor: 'Network' };
const navLabel = (v: ViewKey) => (v === 'start' ? 'Get started' : v === 'account' ? 'Account' : nav.find((n) => n[0] === v)?.[1] || v);
/**
 * Screens that belong to Kinelight Pro: locked (with Upgrade) on a plan that doesn't include them. 'core' screens are
 * open on every plan and locked only in a demo, which is just the Control page (and Account).
 */
const viewFeature: Partial<Record<ViewKey, string>> = {
  busk: 'busk', cues: 'timecode', sfx: 'pyro', tracking: 'tracking', monitor: 'network',
  videomap: 'video_wall', house: 'house', disk: 'venues', bottle: 'core', media: 'core', start: 'core', stage: 'core', patch: 'core', library: 'core', groups: 'core', looks: 'core', network: 'core', settings: 'core',
};

/** Whole days left until an ISO date (0 once it's passed). */
const daysUntil = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400000));

/** ?screen=stage, ?screen=cues or ?screen=bottle: a second-screen window (the first two mirror the main one; the bottle screen follows the bridge). */
const screenMode = typeof window === 'undefined' ? null : ((m) => (m === 'stage' || m === 'cues' || m === 'bottle' ? m : null))(new URLSearchParams(window.location.search).get('screen'));

/** Nothing but the tempo differs between two versions of the show. */
function onlyTempoChanged(a: ShowState, b: ShowState): boolean {
  if (a === b) return true;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof ShowState>) if (k !== 'tempo' && a[k] !== b[k]) return false;
  return true;
}

export default function Home() {
  const [ready, setReady] = useState(false);
  const [backupReady, setBackupReady] = useState(false);
  const [view, setViewState] = useState<ViewKey>('control');
  // The screen you're on is remembered, so a refresh brings you back to it.
  useEffect(() => { try { const v = localStorage.getItem('kinelight-view') as ViewKey | null; if (v && v !== 'control') setViewState(v); } catch { /* ignore */ } }, []);
  const setView = useCallback((v: ViewKey | ((p: ViewKey) => ViewKey)) => setViewState((p) => { const n = typeof v === 'function' ? v(p) : v; try { localStorage.setItem('kinelight-view', n); } catch { /* ignore */ } return n; }), []);
  // A demo licence: just the Control page on the demo stage, nothing sent to the lights.
  const demo = !useCan('core');
  const demoEnds = demo ? licence?.status?.expires : null;
  const demoDaysLeft = demoEnds ? daysUntil(demoEnds) : null;
  const [downOk, setDownOk] = useState('');
  const [fixOpen, setFixOpen] = useState(false);
  /** The L pop-up: closed, the list, or straight to naming a new look. */
  const [looksOpen, setLooksOpen] = useState<false | 'list' | 'record'>(false);
  useSyncExternalStore(licence ? licence.subscribe : () => () => {}, () => licence?.version ?? 0, () => 0);
  const editMac = !!licence?.status?.linked && !!licence.status.valid && licence.status.output === false;
  useEffect(() => { engine.outputAllowed = !editMac; }, [editMac]);
  const [fixLater, setFixLater] = useState(false);
  const [show, setShowState] = useState<ShowState>(emptyShow);
  setFxShow(show);   // the outputs and the 3D wall read the video effects from the show as it is now
  const [prog, setProgState] = useState<Programmer>({ levels: {}, vdim: {} });
  const [selection, setSelection] = useState<number[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [outputOnline, setOutputOnline] = useState(false);
  const [outputBlocked, setOutputBlocked] = useState(false);
  // Light or dark, for the whole app (remembered in this browser).
  const [theme, setThemeState] = useState<'dark' | 'light'>('dark');
  // Dark only (light mode is gone): an old saved 'light' is ignored.
  // Stage and Control are always dark (the beams and faders read best there); Busk has its own light/dark switch
  // (top right); everywhere else follows the light/dark choice, which is remembered.
  const [buskTheme] = useState<'dark' | 'light'>('dark');
  const forcedDark = view === 'stage' || view === 'control';
  const shownTheme = forcedDark ? 'dark' : view === 'busk' ? buskTheme : theme;
  useEffect(() => { document.documentElement.dataset.theme = shownTheme; }, [shownTheme]);
  // High contrast (top bar): grey and thin text becomes white (black in light mode) and bolder. Remembered in this browser.
  // On by default; turning it off is remembered.
  const [contrast, setContrastState] = useState(true);
  useEffect(() => { try { if (localStorage.getItem('kinelight-contrast') === 'normal') setContrastState(false); } catch { /* ignore */ } }, []);
  useEffect(() => { if (contrast) document.documentElement.dataset.contrast = 'high'; else delete document.documentElement.dataset.contrast; }, [contrast]);
  // Running order colours (Settings › Running order colours) as CSS variables.
  const roColorKey = JSON.stringify(show.roColors || {});
  useEffect(() => { const el = document.documentElement; for (const [k, v] of Object.entries(roVars(show))) el.style.setProperty(k, v); }, [roColorKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const setContrast = (on: boolean) => { setContrastState(on); try { localStorage.setItem('kinelight-contrast', on ? 'high' : 'normal'); } catch { /* ignore */ } };
  // Background and accent colour (Settings › Appearance).
  useEffect(() => { look.init(); }, []);
  // Shortcut badges on buttons (top bar keyboard button), remembered in this browser.
  const [showKeys, setShowKeys] = useState(false);
  useEffect(() => { try { if (localStorage.getItem('lumen-show-keys') === '1') setShowKeys(true); } catch { /* ignore */ } }, []);
  useEffect(() => (showKeys ? watchKeyHints() : undefined), [showKeys]);
  const toggleKeys = () => setShowKeys((v) => { try { localStorage.setItem('lumen-show-keys', v ? '0' : '1'); } catch { /* ignore */ } return !v; });
  const setTheme = useCallback(() => { setThemeState('dark'); try { localStorage.setItem('lumen-theme', 'dark'); } catch { /* ignore */ } }, []);
  useEffect(() => { engine.onBlocked = setOutputBlocked; return () => { engine.onBlocked = undefined; }; }, []);
  const [networkForm, setNetworkForm] = useState<NetworkForm>(defaultNetwork);
  const [history, setHistory] = useState<{ ping: number | null; frames: number; time: number }[]>([]);
  const [toast, setToast] = useState('');
  /** The cue just recorded: a pop-up asks for its name and fade. */
  const [recPop, setRecPop] = useState<{ id: number; number: number; fade: number } | null>(null);
  const [blackout, setBlackout] = useState(false);
  const [effects, setEffectsState] = useState<Effect[]>([]);
  // Busking (Busk page): its own programmer and effects; the fader position lives in the engine (it fades there).
  const [buskProg, setBuskProg] = useState<Programmer>({ levels: {}, vdim: {} });
  const [buskEffects, setBuskEffects] = useState<Effect[]>([]);
  const [buskMasters, setBuskMasters] = useState<BuskMasters>(() => { try { const v = JSON.parse(localStorage.getItem('kinelight-busk-masters') || 'null'); if (v?.layers) return { ...defaultMasters(), ...v, layers: { ...defaultMasters().layers, ...v.layers } }; } catch { /* ignore */ } return defaultMasters(); });
  useEffect(() => { engine.buskMasters = buskMasters; const t = setTimeout(() => { try { localStorage.setItem('kinelight-busk-masters', JSON.stringify(buskMasters)); } catch { /* ignore */ } }, 400); return () => clearTimeout(t); }, [buskMasters]);
  const [buskOn, setBuskOn] = useState(false);
  const [buskTouch, setBuskTouch] = useState<'lights' | 'stage' | 'off'>(() => { try { const v = localStorage.getItem('kinelight-busk-touch'); return v === 'stage' || v === 'off' ? v : 'lights'; } catch { return 'lights'; } });
  // Lights with busk values or busk effects are taken from the cues one by one (when touching takes 'lights').
  // Touching a busk control takes those lights; 'Back to cues' gives them back (the busk is kept for next time).
  const [buskTake, setBuskTake] = useState(false);
  const buskEffectsRef = useRef<Effect[]>([]);
  const buskRef = useRef({ live: false, on: false, taken: false, prog: { levels: {}, vdim: {} } as Programmer, effects: [] as Effect[], masters: defaultMasters() });
  // The page you're on decides who has the lights: Control (and every other page) runs the cues and the programmer;
  // the Busk page — here or on the iPad — runs the busk. Leaving the Busk page pauses the busk (it's kept for later).
  const [remoteBusk, setRemoteBusk] = useState(false);
  const remoteBuskTimer = useRef(0);
  const buskLive = view === 'busk' || remoteBusk;
  buskRef.current = { live: buskLive, on: buskOn, taken: buskTouch === 'lights' && buskTake, prog: buskProg, effects: buskEffects, masters: buskMasters };
  useLayoutEffect(() => { if (!engine.buskManual) engine.buskTarget = buskOn && buskLive ? 1 : 0; }, [buskOn, buskLive]);
  const wasLive = useRef(false);
  useEffect(() => { if (wasLive.current && !buskLive && (buskOn || buskTake)) notify('Busk paused — Control has the lights. Open Busk to bring it back'); wasLive.current = buskLive; }, [buskLive]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { buskEffectsRef.current = buskEffects; engine.buskOwn = buskTouch === 'lights' && buskTake && buskLive ? new Set([...Object.keys(buskProg.levels).map(Number), ...buskEffects.flatMap((e) => e.fixtureIds)]) : new Set(); }, [buskTouch, buskTake, buskLive, buskProg, buskEffects]);
  const [buskFade, setBuskFade] = useState(() => { try { return Number(localStorage.getItem('kinelight-busk-fade')) === 5 ? 5 : 2; } catch { return 2; } });
  useLayoutEffect(() => { engine.buskProg = buskProg; engine.buskEffects = buskEffects; engine.buskFade = buskFade; }, [buskProg, buskEffects, buskFade]);
  const [stageMode, setStageMode] = useState<'plan' | '3d'>('plan');
  const [palette, setPalette] = useState(false);
  const [patchFor, setPatchFor] = useState<{ profile: Profile; preset?: { quantity?: number; universe?: number; address?: number } } | null>(null);
  const [builder, setBuilder] = useState<{ profile: Profile | null } | null>(null);
    const networkLoaded = useRef(false);
  const confirmDelete = useRef(0);
  const [help, setHelp] = useState(false);
  /** Side bar groups: the one opened by hand (for the screen it was opened on), else the one the screen is in. */
  const [railPick, setRailPick] = useState<{ g: string; v: ViewKey } | null>(null);
  const railOpen = railPick && railPick.v === view ? railPick.g : null;
  const setRailOpen = (g: string) => setRailPick({ g, v: view });
  // The right-click menu: things open it with their own items (L.openMenu); anywhere else gets the general menu.
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [fixtureWin, setFixtureWin] = useState<number | null>(null);
  // The page on screen can add its own items to the top of the empty-space menu (usePageMenu).
  const pageMenuRef = useRef<(() => MenuItem[]) | null>(null);
  const setPageMenu = useCallback((fn: (() => MenuItem[]) | null) => { pageMenuRef.current = fn; }, []);
  const openMenu = useCallback((e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation?: () => void; target?: EventTarget | null }, title: string, items: MenuItem[]) => {
    // Inside a text box the browser's own menu (copy / paste text) stays.
    if ((e.target as HTMLElement | null)?.closest?.('input:not([type=checkbox]):not([type=range]):not([type=color]), textarea, select, [contenteditable="true"]')) return;
    e.preventDefault(); e.stopPropagation?.(); setMenu({ x: e.clientX, y: e.clientY, title, items });
  }, []);
  // Pyro arming lives only in this session — it is never saved, so a reload is always safe.
  const [sfxArmed, setSfxArmed] = useState(false);
  const [sfxArmedAt, setSfxArmedAt] = useState(0);
  const [sfxArmedIds, setSfxArmedIds] = useState<number[]>([]);
  const [firingIds, setFiringIds] = useState<number[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((m: string) => { setToast(m); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 3200); }, []);
  const setShow = useCallback((fn: (s: ShowState) => ShowState) => setShowState(fn), []);
  // Undo / redo for the show (patch, cues, looks, groups, stage…): a snapshot after each burst of changes.
  // A list of states (each labelled with the change that made it) and where we are in it; undo / redo step
  // along it and the History panel jumps anywhere. `last` is the show as it was when the list was last updated.
  const hist = useRef<{ list: HistoryEntry[]; pos: number; last: ShowState | null; skip: boolean; t: number }>({ list: [], pos: -1, last: null, skip: false, t: 0 });
  const [histN, setHistN] = useState({ undo: 0, redo: 0, v: 0 });
  const [historyOpen, setHistoryOpen] = useState(false);
  // Blind: editing (and recording) without the lights changing. The lights keep the live programmer; everything you
  // touch goes to the blind one, which the stage view shows instead.
  const [blind, setBlindState] = useState(false);
  const [blindProg, setBlindProg] = useState<Programmer>({ levels: {}, vdim: {} });
  const [blindEffects, setBlindEffects] = useState<Effect[]>([]);
  const blindRef = useRef(false); blindRef.current = blind;
  const blindProgRef = useRef(blindProg); blindProgRef.current = blindProg;
  const blindEffectsRef = useRef(blindEffects); blindEffectsRef.current = blindEffects;
  /**
   * The programmer sits on top of the cues. `cueBase` is what the cue stack is running (every GO, move in black, and
   * stopping the show update it); hand changes go on top. Clear throws away the hand changes and goes back to this.
   */
  const cueBase = useRef<{ prog: Programmer; effects: Effect[] }>({ prog: { levels: {}, vdim: {} }, effects: [] });
  const [progDirty, setProgDirty] = useState(false);
  const setProg = useCallback((fn: (p: Programmer) => Programmer) => { if (blindRef.current) { setBlindProg(fn); return; } engine.cancelFade(); setProgState(fn); setProgDirty(true); }, []);
  // Preset fade: clicking a saved palette, swatch or level fades there over this many seconds (top left).
  const [presetFade, setPresetFadeState] = useState(0);
  useEffect(() => { try { const n = Number(localStorage.getItem('lumen-preset-fade')); if (n >= 0 && n <= 10) setPresetFadeState(n); } catch { /* ignore */ } }, []);
  const setPresetFade = useCallback((n: number) => { setPresetFadeState(n); try { localStorage.setItem('lumen-preset-fade', String(n)); } catch { /* ignore */ } }, []);
  const progRef = useRef(prog); progRef.current = prog;
  const fadeProg = useCallback((fn: (p: Programmer) => Programmer) => {
    if (!presetFade || blindRef.current) { setProg(fn); return; }
    const target = fn(progRef.current);
    engine.startFade(target, presetFade, () => {});
    setProgState(target); setProgDirty(true);
  }, [presetFade, setProg]);
  const setEffects = useCallback((fn: (e: Effect[]) => Effect[]) => { if (blindRef.current) setBlindEffects(fn); else { setEffectsState(fn); setProgDirty(true); } }, []);
  const setBlind = useCallback((on: boolean) => {
    if (on === blindRef.current) return;
    if (on) { setBlindProg(engine.current()); setBlindEffects(engine.effects); }
    setBlindState(on);
  }, []);
  /** What a record captures: the blind programmer in Blind, otherwise what's on stage. */
  const captureSource = () => (blindRef.current ? { prog: blindProgRef.current, effects: blindEffectsRef.current } : { prog: engine.current(), effects: engine.effects });

  // Keep the engine pointed at the latest state.
  useLayoutEffect(() => { engine.show = show; engine.prog = prog; engine.effects = effects; engine.blackout = blackout; if (show.tempo) engine.tempo = show.tempo; engine.sfxArmed = sfxArmed; engine.sfxArmedIds = new Set(sfxArmedIds); });
  // Video mapping: the hidden video sampler feeds both engines (live and blind).
  useEffect(() => { videoMapper.start([engine, blindEngine], () => showRef.current); return () => videoMapper.stop(); }, []);
  useLayoutEffect(() => { blindEngine.show = show; blindEngine.prog = blindProg; blindEngine.effects = blindEffects; blindEngine.tempo = engine.tempo; });

  const refreshStatus = useCallback(async () => {
    try {
      const s = (await fetch(`${bridgeBase()}/status`).then((r) => r.json())) as BridgeStatus;
      setStatus(s);
      engine.bridgeHasControl = 'controller' in s;
      if (!networkLoaded.current) { setNetworkForm({ ...defaultNetwork, ...s.settings }); networkLoaded.current = true; }
      setHistory((h) => [...h, { ping: s.latency.ms, frames: s.framesSent, time: Date.now() }].slice(-40));
    } catch { setStatus(null); }
  }, []);

  useEffect(() => {
    // Saved state lives in the browser (its database, older shows in localStorage) — load it after hydration.
    // The database read is async, so everything waits for it: nothing is saved before the real show is in.
    let cancelled = false, stop = () => {};
    const start = () => {
    const saved = hasSavedShow();
    const loaded = loadShow();
    setShowState(loaded);
    // (Low "open" shutter values in the programmer go to the top open value too — see fixShutterLevels.)
    { const p = loadProgrammer(); fixShutterLevels(loaded, p); fixPulseShutters(loaded, p); setProgState(p); cueBase.current = { prog: p, effects: [] }; }
    // Nothing saved in this browser (a new address or browser)? Bring the show back from the backup in the
    // showcontrol folder. Backups only start once that check is done, so a blank show never overwrites one.
    if (saved) setBackupReady(true);
    else fetch(`${bridgeBase()}/backup`).then((r) => (r.ok ? (r.json() as Promise<{ show?: unknown; savedAt?: string }>) : null)).then((b) => {
      if (b?.show) { setShowState(normaliseShow(b.show)); notify(`Show restored from the last backup (saved ${new Date(b.savedAt || Date.now()).toLocaleString()})`); }
      else setView('start');
    }).catch(() => setView('start')).finally(() => setBackupReady(true));
    try { const v = localStorage.getItem('lumen-stage-mode'); if (v === '3d' || v === 'plan') setStageMode(v); } catch { /* ignore */ }
    setReady(true);
    // The Mac app: a .kinelight file double-clicked in Finder (or dropped on the Dock icon) opens here.
    const mac = (window as unknown as { kinelight?: { onOpenShow?: (cb: (f: { name: string; text: string }) => void) => void } }).kinelight;
    if (mac?.onOpenShow && !screenMode) mac.onOpenShow(({ name, text }) => {
      try {
        const f = parseShowFile(text, name);
        if (!window.confirm(`Open ${name}? It replaces the show that's open now — that one is still in your backups.`)) return;
        setShowState(f.show); if (f.programmer) setProgState(f.programmer);
        notify(`Opened ${name}`);
      } catch (e) { notify(e instanceof Error ? e.message : `${name} isn't a Kinelight show file`); }
    });
    appAudio.start(); // so MIDI faders know the app-audio routes
    applySavedZoom();
    fetch(`${bridgeBase()}/fixtures`).then((r) => { if (!r.ok) throw Error(); return r.json(); }).catch(() => fetch('fixture-index.json').then((r) => r.json())).then((p) => setProfiles(p as Profile[])).catch(() => setProfiles([]));
    refreshStatus();
    const timer = setInterval(refreshStatus, 5000);
    if (!screenMode) engine.startOutput(bridgeBase, setOutputOnline);
    return () => { clearInterval(timer); engine.stopOutput(); };
    };
    primeShowFromDb(bridgeBase()).then((from) => { if (from === 'backup' && !cancelled) notify('Show loaded from the Kinelight folder backup — it’s now kept in the browser’s database, with no size limit'); }).finally(() => { if (!cancelled) stop = start(); });
    return () => { cancelled = true; stop(); };
  }, [refreshStatus, notify]);

  // (A change that is only the tempo — the beat follower, a track's beat map — isn't worth writing the whole show out
  // for: it's saved with the next real change.)
  const storedShow = useRef<ShowState | null>(null), backedUpShow = useRef<ShowState | null>(null);
  useEffect(() => { if (!ready || (storedShow.current && onlyTempoChanged(storedShow.current, show))) return; const t = setTimeout(() => { storedShow.current = show; void saveShowJson(JSON.stringify(show)).then((ok) => { if (!ok) notify('Could not save in this browser — your show is still backed up to the Kinelight folder'); }); }, 300); return () => clearTimeout(t); }, [show, ready, notify]);
  // Every change is also backed up to the showcontrol folder (through the bridge), a couple of seconds after it's made.
  useEffect(() => {
    if (!ready || !backupReady || (backedUpShow.current && onlyTempoChanged(backedUpShow.current, show))) return;
    const t = setTimeout(() => { backedUpShow.current = show; fetch(`${bridgeBase()}/backup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(show) }).catch(() => {}); }, 2000);
    return () => clearTimeout(t);
  }, [show, ready, backupReady]);
  // Songs and videos added before backups existed: copy them over once.
  useEffect(() => {
    if (!backupReady) return;
    const ids = (show.productions || []).flatMap((p) => p.acts.flatMap((a) => a.tracks.flatMap((t) => [t.audio, t.video, t.rehearsal].filter(Boolean).map((m) => m!.mediaId))));
    void backupAllMedia(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backupReady]);
  useEffect(() => { if (!ready) return; const t = setTimeout(() => { try { localStorage.setItem(PROGRAMMER_KEY, JSON.stringify(prog)); } catch { /* ignore */ } }, 800); return () => clearTimeout(t); }, [prog, ready]);
  useEffect(() => { try { localStorage.setItem('lumen-stage-mode', stageMode); } catch { /* ignore */ } }, [stageMode]);

  const select = useCallback((ids: number[], mode: 'replace' | 'add' | 'toggle' = 'replace') => {
    setSelection((cur) => {
      if (mode === 'replace') return [...ids];
      if (mode === 'add') return [...cur, ...ids.filter((id) => !cur.includes(id))];
      let next = [...cur];
      for (const id of ids) next = next.includes(id) ? next.filter((x) => x !== id) : [...next, id];
      return next;
    });
  }, []);
  // Ignore selected ids whose fixtures have been deleted.
  const liveSelection = useMemo(() => { const ids = new Set(show.fixtures.map((f) => f.id)); return selection.filter((id) => ids.has(id)); }, [selection, show.fixtures]);

  // Fixtures carried over from Lumen 1 get their real channel order from the new library once it loads.
  useEffect(() => {
    if (!ready || !profiles.length || !show.fixtures.some((f) => f.refresh || !f.ranges || f.rangesV !== RANGES_V)) return;
    const r = refreshFromLibrary(show, profiles);
    setShowState(r.show);
    if (r.count) notify(`Updated the channel lists of ${r.count} fixture${r.count > 1 ? 's' : ''} from the new library`);
  }, [ready, profiles, show, notify]);

  const selectedFixtures = useMemo(() => liveSelection.map((id) => show.fixtures.find((f) => f.id === id)).filter(Boolean) as ShowState['fixtures'], [liveSelection, show.fixtures]);
  const selectedFixturesRef = useRef(selectedFixtures); selectedFixturesRef.current = selectedFixtures;
  const allProfiles = useMemo(() => [...show.customProfiles, ...builtInProfiles, ...profiles], [show.customProfiles, profiles]);

  /** Play back a recorded state (a look or a cue) over its fade time. Palette links are re-read so palette updates follow through. */
  const showRef = useRef(show);
  /** Video map / Video wall timeline fades in progress. */
  const vRamp = useRef<Partial<Record<'videoMap' | 'videoWall', number>>>({});
  useLayoutEffect(() => { showRef.current = show; });
  const play = useCallback((state: Pick<Look, 'name' | 'fade' | 'levels' | 'vdim' | 'aims' | 'effects' | 'refs' | 'intensity' | 'fixtureIds'> & { color?: string }, quiet = false, split?: FadeSplit, holdDark = false, fromCue = false) => {
    const current = showRef.current;
    const now = engine.current();
    let target: Programmer;
    let aims: Record<number, Vec3> = { ...(state.aims || {}) };
    if (state.levels) {
      const ids = Object.keys(state.levels).map(Number);
      // A jump to a cue (scrubbing or skipping on the timeline, not a GO): the stage becomes exactly that cue — lights
      // that later cues brought up but that aren't on at this point go out (and back to home), and only its effects
      // run — so running on from here plays every cue as it should. Smoke, haze and pyro are left as they are.
      const exact = fromCue && !holdDark;
      const keepSfx = exact ? Object.fromEntries(current.fixtures.filter((f) => (f.kind === 'sfx' || !!f.sfx) && now.levels[f.id]).map((f) => [f.id, now.levels[f.id]])) : {};
      const refs = exact ? {} as NonNullable<Programmer['refs']> : { ...(now.refs || {}) };
      ids.forEach((id) => delete refs[id]);
      Object.assign(refs, state.refs || {});
      target = exact ? { levels: { ...keepSfx, ...state.levels }, vdim: { ...(state.vdim || {}) }, refs } : { levels: { ...now.levels, ...state.levels }, vdim: { ...now.vdim, ...(state.vdim || {}) }, refs };
      if (state.refs && Object.keys(state.refs).length) {
        const r = resolveRefs(current, { levels: { ...target.levels }, vdim: target.vdim, refs: state.refs });
        for (const id of Object.keys(state.refs).map(Number)) target.levels[id] = r.prog.levels[id];
        for (const f of r.show.fixtures) if (state.refs[f.id]?.position != null && f.aim) aims = { ...aims, [f.id]: f.aim };
      }
    } else {
      const fx = current.fixtures.filter((f) => state.fixtureIds.includes(f.id));
      target = setIntensity(setColor(now, fx, hexToRgb(state.color || '#ffffff')), fx, (state.intensity ?? 100) / 100);
    }
    // Move in black: a light that's dark before this cue and still dark in it keeps its colour, position and beam — it
    // may already be set for a later cue that brings it up, and moving it back now would only make it swing then.
    // A jump (not a GO) puts every light to the cue as stored: nothing is set up in the dark any more.
    if (!holdDark) engine.mibReady.clear();
    if (holdDark && state.levels && current.moveInBlack !== false) {
      for (const f of current.fixtures) {
        if (!state.levels[f.id] || getIntensity(f, now) > 0.002 || getIntensity(f, target) > 0.002) continue;
        const a = baseValues(f, now), b = target.levels[f.id], groups = channelGroups(fixtureRoles(f));
        if (b) target.levels[f.id] = b.map((x, k) => (groups[k] ? a[k] : x));
      }
    }
    // Fixed fixtures snap to their focus points; the state's effects replace those running on the same fixtures.
    if (Object.keys(aims).length) setShowState((s) => ({ ...s, fixtures: s.fixtures.map((f) => (aims[f.id] ? { ...f, aim: aims[f.id] } : f)) }));
    const exactJump = fromCue && !holdDark && !!state.levels;
    // Effects fade in and out with the cue's fade (a jump puts them straight in).
    engine.fxFadeNext = exactJump || quiet ? 0 : state.fade || 0;
    if (exactJump) setEffectsState(state.effects || []); else setEffectsState((running) => effectsAfter(running, state));
    // A cue: what the cue stack runs now (without anything changed by hand on top) is what Clear goes back to.
    if (fromCue && state.levels) {
      const b = cueBase.current, levels = { ...b.prog.levels }, vdim = { ...b.prog.vdim, ...(state.vdim || {}) };
      for (const id of Object.keys(state.levels).map(Number)) levels[id] = target.levels[id];
      const refs = { ...(b.prog.refs || {}) }; Object.keys(state.levels).forEach((id) => delete refs[Number(id)]); Object.assign(refs, state.refs || {});
      cueBase.current = exactJump ? { prog: { levels: { ...target.levels }, vdim: { ...target.vdim }, refs: { ...(target.refs || {}) } }, effects: state.effects || [] } : { prog: { levels, vdim, refs }, effects: effectsAfter(b.effects, state) };
      if (exactJump) setProgDirty(false);
    }
    // A GO only takes the lights it changes (anything still fading keeps its own timing); a jump takes everything.
    engine.startFade(target, state.fade || 0, (p) => setProgState(p), split, exactJump);
    if (!quiet) notify(`${state.name}${state.fade ? ` — fading over ${state.fade}s` : ''}`);
  }, [notify]);
  const fireLook = useCallback((id: number) => {
    const look = show.looks.find((l) => l.id === id); if (!look) return;
    const st = lookToPlay(showRef.current, look);
    // In Blind the look goes into the blind programmer: nothing changes on stage.
    if (blindRef.current) { setBlindProg((p) => ({ ...p, levels: { ...p.levels, ...(st.levels || {}) }, vdim: { ...p.vdim, ...(st.vdim || {}) } })); setBlindEffects((e) => effectsAfter(e, st)); notify(`${look.name} (blind)`); return; }
    play(st); player.record('look', id);
  }, [show.looks, play, notify]);

  // Cue list playback
  const [currentCue, setCurrentCue] = useState<number | null>(null);
  const cueTimers = useRef<number[]>([]);
  // The show's beat maps, for the player, snapping and the drawing loops (kept in step on every render).
  const saveTrackLevel = useCallback((mediaId: string, patch: Partial<TrackLevel>) => setShowState((st) => ({ ...st, trackLevels: { ...(st.trackLevels || {}), [mediaId]: { peak: 0, rmsDb: -100, ...(st.trackLevels?.[mediaId] || {}), ...patch } } })), []);
  beatStore.maps = show.beatMaps;
  fadeStore.kinds = fadeKindsOf(show.fadeKinds);
  levelStore.all = show.trackLevels || {};
  levelStore.save = saveTrackLevel;
  const sortedCues = useMemo(() => orderedCues(show), [show]);
  // Keep the running order consistent (cues filed under the piece they're on, steps with their piece's act) whenever
  // the show changes, so GO always knows what's next.
  useEffect(() => { const fixed = repairRunningOrder(show); if (fixed) setShowState(fixed); }, [show]);
  // The song new cues are recorded into: the one picked on the Cues screen, or the song of the live cue.
  const [activeSong, setActiveSong] = useState<number | null>(null);
  // Timing of the cue that was last run, for the animated GO panel.
  const [cueRun, setCueRun] = useState<{ id: number; at: number; delay: number; fade: number; follow: number | null; nextId: number | null; due: number; nextDelay: number } | null>(null);
  const cueRunRef = useRef(cueRun); const cueRunWall = useRef(0); useEffect(() => { cueRunRef.current = cueRun; cueRunWall.current = performance.now(); }, [cueRun]);
  const cuesRef = useRef(sortedCues);
  useLayoutEffect(() => { cuesRef.current = sortedCues; });
  // The running order as numbered lines (every step and cue, top to bottom) and where the show is in it: GO always
  // runs the line after `pos`, and a follow always goes on to the next line down.
  const runLines = useMemo(() => runList(activeProduction(show), sortedCues), [show, sortedCues]);
  const linesRef = useRef(runLines);
  useLayoutEffect(() => { linesRef.current = runLines; });
  const [pos, setPosState] = useState(-1);
  const posRef = useRef(-1);
  const setPos = (n: number) => { posRef.current = n; setPosState(n); };
  // What the running order needs next is got ready ahead of time (fetched, if it isn't in this browser yet): the next
  // few sound / video files and the next piece's song and video — so a piece's video is there when its first cue
  // goes, not some seconds after it.
  useEffect(() => {
    const ids: (string | undefined)[] = []; let found = 0;
    const here = runLines[pos]; let last = here && here.kind !== 'step' ? (here.kind === 'cue' ? here.cue.trackId : here.track.id) : null;
    for (let k = pos + 1; k < runLines.length && found < 3; k++) {
      const l = runLines[k];
      if (l.kind === 'step') { if (l.lx.media) { ids.push(l.lx.media.mediaId); found++; } continue; }
      const tid = l.kind === 'cue' ? l.cue.trackId : l.track.id;
      if (tid == null || tid === last) continue;
      last = tid; found++;
      const t = l.kind === 'piece' ? l.track : findTrack(showRef.current, tid);
      if (t) ids.push(t.audio?.mediaId, t.video?.mediaId);
    }
    warmMedia(ids);
  }, [pos, runLines]);
  /** When each line last ran (Date.now()), for the iPad's "how long ago" list. */
  const ranAt = useRef<Record<number, number>>({});
  // When each line's time was last set on the wall clock (for Pause: the show's clock stands still while paused, so
  // on carrying on everything moves on by exactly the time it was held — or since it was set, if set while paused).
  const ranWall = useRef<Record<number, number>>({});
  const setRan = (k: number, showAt: number) => { ranAt.current[k] = showAt; ranWall.current[k] = Date.now(); };
  // Every GO there has been (a cue, a piece, a step — by hand, by a follow or by the timeline), with the time it went,
  // for the show timeline on the right. Kept across refreshes until it's cleared there.
  const [goLog, setGoLog] = useState<{ at: number; n: number; label: string; color?: string; len?: number }[]>(() => { try { return JSON.parse(localStorage.getItem('kinelight-golog') || '[]'); } catch { return []; } });
  useEffect(() => { try { localStorage.setItem('kinelight-golog', JSON.stringify(goLog.slice(-500))); } catch { /* ignore */ } }, [goLog]);
  const logGo = (k: number) => { const ln = linesRef.current[k]; if (!ln) return; const show = showRef.current; const label = ln.kind === 'cue' ? `Q${ln.cue.number}${ln.cue.name ? ' ' + ln.cue.name : ''}${findTrack(show, ln.cue.trackId) ? ' · ' + findTrack(show, ln.cue.trackId)!.name : ''}` : ln.kind === 'piece' ? ln.track.name : stepLabel(show, ln.lx); const color = ln.kind === 'step' ? roColor(show, ln.lx.kind) : '#8fd14f';
    // How long it runs, for its block on the show timeline: a step's length, a piece's track (from its first cue), a cue's fade.
    const trackLen = (id: number | null | undefined) => { const t = findTrack(show, id); return t ? Math.max(0, (t.trimEnd || t.duration || 0) - (t.trimStart || 0)) : 0; };
    const firstOfPiece = ln.kind === 'cue' && linesRef.current.findIndex((l) => l.kind === 'cue' && l.cue.trackId === ln.cue.trackId) === k;
    const len = ln.kind === 'step' ? stepLenRef.current(ln.lx) : ln.kind === 'piece' ? trackLen(ln.track.id) : firstOfPiece ? trackLen(ln.cue.trackId) : Math.max(1, (ln.cue.delay || 0) + ln.cue.fade);
    // The same line again straight away (the timeline running a piece's first cue as it starts) isn't a new GO.
    setGoLog((g) => { const last = g[g.length - 1]; if (last && last.n === ln.n && Date.now() - last.at < 3000) return g; return [...g.slice(-499), { at: Date.now(), n: ln.n, label, color, len }]; }); };
  // Move in black: lights that are out now look as far ahead as they need — to the next cue that brings their dimmer
  // (or virtual dimmer) up — and take that cue's colour, position and beam now, while nobody can see them move, so they
  // don't swing or change colour as they fade up. Cues in between that leave them dark don't move them back (see play).
  // `fromIndex`: after a piece's end blackout (or loading a piece), every light is dark — get them ready for what comes
  // next from that point in the cue list (the next piece's first cue, for the lights it brings up).
  const moveInBlack = (cueId: number | null, fromIndex?: number, secs?: number) => {
    const s0 = showRef.current;
    if (s0.moveInBlack === false || engine.blackout) return;
    const list = cuesRef.current, forced = fromIndex !== undefined, i = forced ? fromIndex : list.findIndex((c) => c.id === cueId), cue = list[i];
    if (i >= list.length - 1) return;
    if (!forced && (!cue || cue.noMib || currentCueRef.current !== cueId)) return;
    const now = engine.current();
    const tracking = s0.cueMode === 'tracking';
    // Each cue coming up as it will play: what it holds for each light, over what's on stage now, with its palettes
    // worked out the way GO will play them (so a light doesn't get ready on a palette's old values).
    const states: { has: Record<number, number[]>; prog: Programmer }[] = [];
    const run: { levels: Record<number, number[]>; vdim: Record<number, number>; refs: NonNullable<Cue['refs']> } = tracking ? (() => { const st = trackedState(list, i); return { levels: { ...st.levels }, vdim: { ...st.vdim }, refs: { ...st.refs } }; })() : { levels: {}, vdim: {}, refs: {} };
    const stateAt = (j: number) => {
      for (let k = i + 1 + states.length; k <= j; k++) {
        const c = list[k];
        let has: Record<number, number[]>, vd: Record<number, number>, refs: NonNullable<Cue['refs']>;
        if (tracking) {
          Object.assign(run.levels, c.levels || {}); Object.assign(run.vdim, c.vdim || {});
          for (const id of Object.keys(c.levels || {})) delete run.refs[Number(id)];
          Object.assign(run.refs, c.refs || {});
          has = run.levels; vd = run.vdim; refs = run.refs;
        } else { has = c.levels || {}; vd = c.vdim || {}; refs = c.refs || {}; }
        const prog: Programmer = { levels: { ...now.levels, ...has }, vdim: { ...now.vdim, ...vd } };
        if (Object.keys(refs).length) {
          const r = resolveRefs(s0, { levels: { ...prog.levels }, vdim: prog.vdim, refs });
          for (const id of Object.keys(refs).map(Number)) if (r.prog.levels[id]) prog.levels[id] = r.prog.levels[id];
        }
        states.push({ has: { ...has }, prog });
      }
      return states[j - i - 1];
    };
    const busy = new Set(engine.effects.flatMap((e) => e.fixtureIds));
    const levels = { ...now.levels };
    let moved = 0;
    for (const f of s0.fixtures) {
      // Dark now: its dimmer — or its virtual dimmer — at zero.
      if (busy.has(f.id) || getIntensity(f, now) > 0.002) continue;
      // The first cue coming up that brings it up.
      let target: Programmer | null = null;
      for (let j = i + 1; j < list.length; j++) { const st = stateAt(j); if (st.has[f.id] && getIntensity(f, st.prog) > 0.002) { target = st.prog; break; } }
      if (!target) continue;
      // A light with no dimmer channel and no virtual dimmer is dark only because its colour is at zero: its colour is
      // its brightness, so the colour can't be set in black (it would light up). Position and beam still get ready.
      const colourIsLevel = !caps(f).intensity.length && now.vdim[f.id] == null;
      const a = baseValues(f, now), b = baseValues(f, target), groups = channelGroups(fixtureRoles(f));
      const v = a.map((x, k) => (groups[k] && !(colourIsLevel && groups[k] === 'color') ? b[k] : x));
      if (v.every((x, k) => x === a[k])) continue;
      levels[f.id] = v; moved++; engine.mibReady.add(f.id);
      cueBase.current = { ...cueBase.current, prog: { ...cueBase.current.prog, levels: { ...cueBase.current.prog.levels, [f.id]: v } } };
    }
    if (!moved) return;
    engine.startFade({ ...now, levels }, secs ?? Math.max(0, s0.mibFade ?? 1.5), (p) => setProgState(p));
  };
  const moveInBlackRef = useRef(moveInBlack); moveInBlackRef.current = moveInBlack;
  const goCue = useCallback(function run(id: number, follow = true, fromTimeline = false, snap = false) {
    cueTimers.current.forEach(cancel); cueTimers.current = [];
    const cue = cuesRef.current.find((c) => c.id === id);
    if (!cue) return;
    setCurrentCue(cue.id);
    { const k = linesRef.current.findIndex((l) => l.kind === 'cue' && l.cue.id === cue.id); if (k >= 0) { setPos(k); setRan(k, Date.now()); logGo(k); } }
    if (cue.trackId != null) setActiveSong(cue.trackId);
    
    player.record('cue', cue.id);
    // House lights changes in the running order that lead into this piece go with its first cue.
    if (!fromTimeline && !snap && cue.trackId != null && cuesRef.current.find((c) => c.trackId === cue.trackId)?.id === cue.id) {
      const prod = activeProduction(showRef.current);
      if (prod && cue.trackId != null) for (const lx of lxAutoHouse(prod, cue.trackId)) if (lx.preset != null) housePreset(engine.house, setShowState, showRef.current, lx.preset, lx.fade ?? null);
    }
    // Running a song's first cue by hand loads its track, and starts it if the song is set to play with its first cue.
    const song = fromTimeline ? null : findTrack(showRef.current, cue.trackId);
    if (song && (song.audio || song.video)) {
      const first = cuesRef.current.filter((c) => c.trackId === song.id)[0];
      // Plays unless it's been set not to (older and imported pieces have no setting: they play).
      const start = first?.id === cue.id && song.autoplay !== false;
      // A piece starting is a clean start for sound: clips from the running order still playing in players of their own
      // stop, as a clip in the main player always has when a piece loads.
      if (start) side.stop();
      if (player.track?.id !== song.id || start) player.load(song).then(() => { if (start && !player.playing && player.track?.id === song.id) player.play().catch(() => notify('Press play — the browser blocked autoplay')); });
    }
    // Split timing: up and down fades with their own delays (set per cue on the timeline). Otherwise one fade after the delay.
    // Also colour / position / beam with their own times, and the light-by-light spread.
    const hasTimes = !!cue.times && Object.values(cue.times).some((x) => x != null);
    const split = !snap && (cue.fadeDown != null || cue.delayOut != null || hasTimes || (cue.spread || 0) > 0);
    const splitTiming: FadeSplit | undefined = split ? {
      down: cue.fadeDown ?? cue.fade, delayUp: cue.delay || 0, delayDown: cue.delayOut ?? cue.delay ?? 0,
      attr: hasTimes ? cue.times : undefined, spread: cue.spread || 0,
      order: (cue.spread || 0) > 0 ? showRef.current.fixtures.filter((f) => cue.levels[f.id]).map((f) => ({ id: f.id, x: fixturePosition(f, showRef.current).x, fid: f.fid })).sort((a, b) => a.x - b.x || a.fid - b.fid).map((o) => o.id) : undefined,
    } : undefined;
    const length = splitTiming ? fadeLength(cue.fade, splitTiming) : cue.fade;
    // When the next cue goes (counted from this GO): this cue's delay, then its fade unless the follow counts from its
    // start, then the follow. The next cue's own delay comes on top before its lights move, so every delay counts.
    { const list = cuesRef.current, i = list.findIndex((c) => c.id === cue.id); const nx = list[i + 1]; const d = snap ? 0 : cue.delay || 0, f = snap ? 0 : cue.fade;
      const due = cue.follow == null ? 0 : (split ? (cue.followStart ? 0 : length) : d + (cue.followStart ? 0 : f)) + cue.follow;
      setCueRun({ id: cue.id, at: performance.now(), delay: d, fade: f, follow: follow ? cue.follow : null, nextId: nx?.id ?? null, due, nextDelay: nx && nx.trackId === cue.trackId ? nx.delay || 0 : 0 }); }
    const start = () => {
      const songName = findTrack(showRef.current, cue.trackId)?.name;
      // Tracking: a cue only holds what it changed, so it plays as every cue up to it laid over each other (jumping
      // to it gives the same stage as running through).
      const tracked = showRef.current.cueMode === 'tracking' ? (() => { const list = cuesRef.current; const st = trackedState(list, list.findIndex((c) => c.id === cue.id)); return { levels: st.levels, vdim: st.vdim, aims: st.aims, refs: st.refs, effects: st.effects }; })() : {};
      play({ ...cue, ...tracked, fade: snap ? 0 : cue.fade, name: `${songName ? songName + ' · ' : ''}Cue ${cue.number}${cue.name ? ' ' + cue.name : ''}` }, snap, splitTiming, !snap, true);
      // Move in black: once this cue has finished, dark moving lights get ready for the next cue they're in.
      if (!snap) cueTimers.current.push(later(() => moveInBlackRef.current(cue.id), length * 1000 + 400));
      // A follow goes on to the next line of the running order (a cue, or a step before the next piece).
      if (follow && cue.follow != null) cueTimers.current.push(later(() => goRef.current(), ((cue.followStart ? 0 : length) + cue.follow) * 1000));
      if (cue.popNext && !fromTimeline) cueTimers.current.push(later(() => popUp(), length * 1000));
      // A piece whose follow counts from its start: the countdown begins with its first cue.
      if (!fromTimeline && song && song.autoNext != null && song.autoNextStart && cuesRef.current.filter((c) => c.trackId === song.id)[0]?.id === cue.id) { const sec = song.autoNext; cancel(stepTimer.current); stepTimer.current = later(() => goOnRef.current(pieceLastLine(linesRef.current, song.id), true), sec * 1000); setRoRun({ lxId: null, pieceId: song.id, at: Date.now(), len: 0, nextAt: Date.now() + sec * 1000, nextLen: Math.max(0.1, sec) }); }
    };
    if (cue.delay > 0 && !snap && !split) cueTimers.current.push(later(start, cue.delay * 1000)); else start();
  }, [play, notify]);
  const goCueRef = useRef(goCue); goCueRef.current = goCue;
  // Running-order steps between pieces (audio playback, video, house changes not set to go by themselves): GO runs
  // each one before the next piece's first cue.
  const [stepPlaying, setStepPlaying] = useState<number | null>(null);
  // Fade steps: ramp what's playing (a piece's track or a step's audio / video) to a volume over a time, holding still
  // while the show is paused; at silence it can stop it (and puts the volume back for next time).
  // `P` is the player it's in: the main one, or — for a sound clip playing alongside something else — its own.
  const fadeSound = (P: ShowPlayer, to: number, secs: number, stop: boolean) => soundFade(P, to, secs, stop, () => pausedFlag.current);
  const pausedFlag = useRef(false);
  // Fade steps on a picture: take the video wall's level — how much of the video the wall on the stage and the screen
  // output show — to a level over a time, holding still while the show is paused, and only for as long as that Q is
  // what's loaded. A fade to nothing that also stops the Q keeps the level the picture had (picBack): the next video
  // starts back there, as the volume is put back for the sound.
  const picFade = useRef(0), picBack = useRef<number | null>(null);
  // A piece whose picture a Panic faded out: playing it on from where it stopped brings the picture back (as its
  // lights come back with its next cue). Forgotten as soon as anything else sets the wall's level, or another track loads.
  const panicPic = useRef<{ id: number; level: number } | null>(null);
  useEffect(() => player.subscribe(() => {
    const p = panicPic.current; if (!p) return;
    if (player.track?.id !== p.id) { panicPic.current = null; return; }
    if (player.playing) { panicPic.current = null; wallTo(showRef.current, setShowState, p.level, 1, { paused: () => pausedFlag.current }); }
  }), []);
  // The fade itself runs outside the page (wallFade): the show is told once where the wall is going, the screen output
  // does the fade as one even move and the previews follow it. (Stepping the level through the show redrew the whole
  // app — and rebuilt the 3D stage — 25 times a second, which is what made picture fades jumpy.)
  // A fade up on a video that has only just been run waits for its picture (see pictureWait): it starts when the
  // video is really there, so it comes up from black instead of popping in part-way.
  const fadePicture = (to: number, secs: number, stop: boolean, alone: boolean) => {
    const wall = showRef.current.videoWall; if (!wall) return false;
    window.clearInterval(vRamp.current.videoWall);
    const from = wallFade.now(wall.brightness ?? 1), id = ++picFade.current, tid = player.track?.id;
    picBack.current = stop && to <= 0 ? from : null; panicPic.current = null;
    const wait = pictureWait(to > from, tid);
    return wallTo(showRef.current, setShowState, to, secs, {
      paused: () => pausedFlag.current || wait(), live: () => picFade.current === id && player.track?.id === tid,
      done: () => { if (stop && to <= 0 && alone) stopLoaded(); },
    });
  };
  const runStep = useCallback(async (lx: LxChange) => {
    if (lx.kind === 'fade') {
      const f = lx.fadeOf; if (!f) { notify('Choose what this fade does'); return; }
      if (f.what === 'house') { const zs = showRef.current.house?.zones || []; houseGo(engine.house, setShowState, showRef.current, Object.fromEntries(zs.map((z) => [z.id, f.to / 100])), f.secs); notify(stepLabel(showRef.current, lx)); return; }
      let k = fadeTargetLine(linesRef.current, f.ref);
      // No Q chosen: whatever is playing from the lines before this one (the track or file it follows on from).
      if (k < 0) { const me = linesRef.current.findIndex((l) => l.kind === 'step' && l.lx.id === lx.id); for (let j = (me < 0 ? posRef.current : me) - 1; j >= 0; j--) { const l = linesRef.current[j]; if ((l.kind === 'step' && !!stepPlayer(l.lx.id)) || (l.kind !== 'step' && player.track?.id === (l.kind === 'cue' ? l.cue.trackId : l.track.id))) { k = j; break; } } }
      const ln = linesRef.current[k];
      if (!ln) { notify(player.media || side.any ? 'Choose which Q this fade fades' : 'Nothing is playing to fade'); return; }
      if (ln.kind === 'step' && ln.lx.kind === 'spotify') {
        if (f.what === 'video') { notify('Spotify has no picture to fade'); return; }
        try { await fetch(`${bridgeBase()}/spotify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: f.stop && f.to === 0 ? 'fadeStop' : 'fade', volume: f.to, seconds: f.secs, app: showRef.current.spotifyApp || 'Spotify' }) }); } catch { notify('Spotify needs the Kinelight bridge on this Mac'); }
        return;
      }
      // The player that Q is in: the main one, or — for a sound clip playing alongside something else — its own.
      const P: ShowPlayer | null = ln.kind === 'step' ? stepPlayer(ln.lx.id) : player.track?.id === (ln.kind === 'cue' ? ln.cue.trackId : ln.track.id) ? player : null;
      if (!P) { notify(`Q${ln.n} isn’t playing — nothing to fade`); return; }
      // Its picture (alone, or with its sound — then the sound's fade does the stopping).
      let pic = false;
      if (f.what === 'video' || f.what === 'both') {
        const why = P !== player || !player.track?.video ? `Q${ln.n} has no picture to fade` : fadePicture(f.to / 100, f.secs, !!f.stop, f.what === 'video') ? '' : 'Add a video wall on the Stage page to fade the picture';
        if (why) { notify(why); if (f.what === 'video') return; } else pic = true;
      }
      if (f.what !== 'video' && !fadeSound(P, f.to / 100, f.secs, !!f.stop)) { notify(`Q${ln.n} isn’t playing — nothing to fade`); return; }
      notify(`Fading Q${ln.n}${f.what === 'video' ? '’s picture' : pic ? '’s sound and picture' : ''} to ${f.to}% over ${f.secs} s`);
      return;
    }
    if (lx.kind === 'break') return;
    if (lx.kind === 'mixer') {
      // The Sound mixer's faders fade to the step's levels.
      if (!lx.mixer || !Object.keys(lx.mixer.levels).length) { notify('Set the levels for this Mixer step first (Edit)'); return; }
      const r = runScene(lx.mixer);
      notify(r.count ? `Mixer → ${lx.note || 'new levels'} over ${lx.mixer.secs} s${r.missing.length ? ` (not on this Mac’s mixer: ${r.missing.slice(0, 3).join(', ')})` : ''}` : 'This Mac’s Sound mixer has none of this step’s feeds — check the feed names');
      return;
    }
    if (lx.kind === 'wait') { notify(`Waiting ${lx.wait ?? 10} s…`); return; }
    if (lx.kind === 'spotify') {
      // Spotify on this Mac, through its AppleScript (the bridge runs one fixed script).
      const sp = lx.spotify; if (!sp) { notify('Choose what this Spotify step does'); return; }
      if (sp.action === 'playUri' && !sp.uri) { notify('Choose a playlist (or paste a Spotify link) for this step'); return; }
      try { const r = await fetch(`${bridgeBase()}/spotify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...sp, app: showRef.current.spotifyApp || 'Spotify' }) }); const j = await r.json() as { ok?: boolean; error?: string }; if (!j.ok) notify(j.error || 'Spotify didn’t respond'); else notify(stepLabel(showRef.current, lx)); } catch { notify('Spotify needs the Kinelight bridge on this Mac — restart Kinelight'); }
      return;
    }
    if (lx.kind === 'timer') { notify(`Timer running — ${lx.timerUntil ? `until ${lx.timerUntil}` : mmss(lx.timer ?? 300)}`); return; }
    if (lx.kind === 'house') { if (lx.preset != null) { const n = housePreset(engine.house, setShowState, showRef.current, lx.preset, lx.fade ?? null); if (n) notify(`House → ${n}`); } else notify('Choose a house preset for this change'); return; }
    if (!lx.media) { notify(`Choose the ${lx.kind === 'audio' ? 'audio' : 'video'} for this step first`); return; }
    stoppedSteps.delete(lx.id);
    // Played through the show player as a little track of its own, so it uses the sound output and the video wall.
    const t: Track = { id: -lx.id, name: lx.note || lx.media.name, audio: lx.kind === 'audio' ? lx.media : null, video: lx.kind === 'video' ? lx.media : null, fps: 25, duration: lx.media.duration, events: [], ...(lx.trimStart ? { trimStart: lx.trimStart } : {}), ...(lx.trimEnd ? { trimEnd: lx.trimEnd } : {}) };
    // A video's picture starts at its own level when it has one (0 to start in black and bring it up with a Fade step).
    // Without one it starts as the video wall is — or, after a Fade step that took the picture out and stopped it,
    // back where the picture was before that fade.
    let noWall = false;
    if (lx.kind === 'video') {
      const wall = showRef.current.videoWall, now = wallFade.now(wall?.brightness ?? 1);
      const to = lx.pictureAt != null ? lx.pictureAt / 100 : picBack.current;
      picBack.current = null;
      if (to != null && !wall) noWall = lx.pictureAt != null;
      else if (to != null && wall) { picFade.current++; window.clearInterval(vRamp.current.videoWall); if (Math.abs(to - now) > 0.001 || wallFade.running) { wallFade.put(to); outputs.cut({ ...wall, brightness: to }); setShowState((s) => (s.videoWall ? { ...s, videoWall: { ...s.videoWall, brightness: to } } : s)); } }
    }
    // A sound clip plays alongside whatever is already playing (in a player of its own); a video takes the screen and a
    // clip playing there carries on. See playStep.
    try {
      const where = await playStep(lx.id, lx.kind, t, !!lx.loop);
      if (where === 'main') setStepPlaying(lx.id);
      if (where) notify(`Playing ${lx.media.name}${noWall ? ' — this show has no video wall, so its picture’s starting level can’t be set (add one on the Stage page)' : ''}`);
    } catch { notify('Press play — the browser blocked playback'); }
  }, [notify]);
  const stopStep = useCallback((id?: number) => {
    // A step in the main player is taken right out of it (eject): nothing of a video stays up on the screen, and the
    // stage lights are left alone — a running-order file has none of its own. (The player's ordinary stop skips back
    // to the start, which lets go of the lights as going back to the top of a piece does, and leaves a frame showing.)
    // One line's Stop button: that step, in whichever player it is. With no line given: everything the running order is playing.
    if (typeof id === 'number') { stoppedSteps.add(id); if (player.track?.id === -id) { player.eject(); setStepPlaying(null); } side.stop(id); return; }
    if (player.track && player.track.id < 0) { stoppedSteps.add(-player.track.id); player.eject(); }
    for (const sid of side.ids()) stoppedSteps.add(sid);
    side.stop(); setStepPlaying(null);
  }, []);
  // Sound clips playing alongside, in players of their own (their step ids) — for each line's Stop button.
  const sideKey = useSyncExternalStore(side.subscribe, () => side.key, () => '');
  const alongside = useMemo(() => (sideKey ? sideKey.split(',').map(Number) : []), [sideKey]);
  useEffect(() => player.subscribe(() => { if (stepPlaying != null && (!player.track || player.track.id !== -stepPlaying || !player.playing)) setStepPlaying(null); }), [stepPlaying]);
  // Follows: after a running-order step, the next step or cue can go by itself (a Wait always does).
  const stepTimer = useRef(0);
  const goRef = useRef<() => void>(() => {});
  /** Go on from a line (see goOn): what a Follow calls. */
  const goOnRef = useRef<(from: number, keepCues?: boolean) => void>(() => {});
  // What the running order is doing, for the GO panel and the progress fills on the Shows screen.
  const [roRun, setRoRun] = useState<RoRun | null>(null);
  const stepLenRef = useRef<(lx: LxChange) => number>(() => 0);
  const stepLen = (lx: LxChange, start = Date.now()) => (lx.kind === 'fade' || lx.kind === 'mixer') ? fadeSecs(lx) : lx.kind === 'spotify' ? spotifySecs(lx) : lx.kind === 'timer' ? timerSecs(lx, start) : lx.kind === 'wait' ? lx.wait ?? 10 : lx.kind === 'house' ? lx.fade ?? showRef.current.house?.presets?.find((p) => p.id === lx.preset)?.fade ?? 0 : lx.kind === 'audio' || lx.kind === 'video' ? lxLen(lx) : 0;
  useEffect(() => { stepLenRef.current = stepLen; });
  const startStep = (lx: LxChange, offset = 0) => setRoRun({ lxId: lx.id, pieceId: null, at: Date.now() - offset * 1000, len: stepLen(lx, Date.now() - offset * 1000), nextAt: null, nextLen: 0 });
  const roRunRef = useRef<RoRun | null>(null); const roRunWall = useRef(0); useEffect(() => { roRunRef.current = roRun; roRunWall.current = Date.now(); }, [roRun]);
  const followStep = useCallback((lx: LxChange, offset = 0) => {
    cancel(stepTimer.current);
    // Follow delays count from the end: of an audio / video file (unless set to count from its start), of a house fade.
    const presetFade = lx.kind === 'house' ? lx.fade ?? showRef.current.house?.presets?.find((p) => p.id === lx.preset)?.fade ?? 0 : 0;
    if (lx.kind === 'break') return;
    const fromStart = followsFromStart(lx);
    // A timer: when it's over, the "Timer finished" pop-up (its follow, if on, counts from the end like a file's).
    const tLen = lx.kind === 'timer' ? stepLen(lx, Date.now() - offset * 1000) : 0;
    // A timer: its window pops up straight away and counts down; at zero it shows Close.
    if (lx.kind === 'timer') setTimerPop({ label: stepLabel(showRef.current, lx), endAt: Date.now() + Math.max(0, tLen - offset) * 1000, lxId: lx.id, startAt: Date.now() - offset * 1000 });
    const after = lx.kind === 'wait' ? lx.wait ?? 10 : lx.follow != null ? lx.follow + (fromStart ? 0 : ((lx.kind === 'audio' || lx.kind === 'video') ? lxLen(lx) : 0) + presetFade + tLen + (lx.kind === 'spotify' ? spotifySecs(lx) : 0) + fadeSecs(lx)) : null;
    // Pop-up on a house change: when its fade is done (with a Follow too, the follow still goes on by itself after).
    if (lx.popNext && lx.kind === 'house') later(() => { if (linesRef.current[posRef.current]?.kind === 'step' && (linesRef.current[posRef.current] as { lx: LxChange }).lx.id === lx.id) popUp(); }, Math.max(0, presetFade - offset) * 1000);
    if (after == null) return;
    // `offset`: skipped into this line part-way (from the GO panel tracker), so that much of the countdown has gone.
    const left = Math.max(0, after - offset);
    // A Wait set to pop up: when it's over, the pop-up asks for GO instead of going by itself.
    // The follow goes on from this line — also when a piece's own cues have moved the show's place meanwhile.
    stepTimer.current = later(() => (lx.kind === 'wait' && lx.popNext && lx.follow == null ? popUp() : goOnRef.current(linesRef.current.findIndex((l) => l.kind === 'step' && l.lx.id === lx.id))), left * 1000);
    setRoRun((r) => ({ ...(r ?? { lxId: lx.id, pieceId: null, at: Date.now() - offset * 1000, len: 0 }), nextAt: Date.now() + left * 1000, nextLen: Math.max(0.1, after) }));
  }, []);
  /**
   * A sound or video step whose Follow counts from the end of its file: once the file is really playing, the countdown
   * is set from the file itself — its real length, from the moment it actually started — not from the length noted
   * when it was added to the show.
   */
  const settleFollow = useCallback((lx: LxChange) => {
    if ((lx.kind !== 'audio' && lx.kind !== 'video') || lx.follow == null || followsFromStart(lx) || pausedFlag.current) return;
    const P = stepPlayer(lx.id), cur = linesRef.current[posRef.current], ro = roRunRef.current;
    if (!P || !P.media || !P.playing || !cur || cur.kind !== 'step' || cur.lx.id !== lx.id || !ro || ro.lxId !== lx.id || ro.nextAt == null) return;
    const end = Math.min(P.end, P.duration || 0); if (!(end > 0)) return;
    const left = Math.max(0, end - P.time) + lx.follow;
    if (Math.abs(left - (ro.nextAt - Date.now()) / 1000) < 0.15) return;
    cancel(stepTimer.current);
    stepTimer.current = later(() => goOnRef.current(linesRef.current.findIndex((l) => l.kind === 'step' && l.lx.id === lx.id)), left * 1000);
    setRoRun((r) => (r && r.lxId === lx.id ? { ...r, nextAt: Date.now() + left * 1000 } : r));
  }, []);
  const runStarted = useRef(false);
  // Pop-up cue: when a line set to pop up finishes, the next piece is loaded and a pop-up says what's next and that
  // it's waiting for GO. GO (Space) closes it and carries on.
  const [popGo, setPopGo] = useState<{ n: number; label: string; why?: string; timer?: boolean } | null>(null);
  const [timerPop, setTimerPop] = useState<{ label: string; endAt: number; lxId: number; startAt: number; mini?: boolean } | null>(null);
  const timerPopWall = useRef(0); useEffect(() => { timerPopWall.current = Date.now(); }, [timerPop]);
  const popUp = (why?: string) => {
    const k = posRef.current + 1, ln = linesRef.current[k]; if (!ln) return;
    const show = showRef.current;
    const label = ln.kind === 'step' ? stepLabel(show, ln.lx) : ln.kind === 'piece' ? ln.track.name : `${findTrack(show, ln.cue.trackId)?.name ?? ''}${findTrack(show, ln.cue.trackId) ? ' · ' : ''}Q${ln.cue.number}${ln.cue.name ? ' ' + ln.cue.name : ''}`;
    // Loaded and ready (not playing) so GO starts it straight away.
    const tr = ln.kind === 'piece' ? ln.track : ln.kind === 'cue' ? findTrack(show, ln.cue.trackId) : undefined;
    if (tr && (tr.audio || tr.video) && player.track?.id !== tr.id && !player.busy) void player.load(tr).catch(() => {});
    setPopGo({ n: ln.n, label, why });
  };
  // Set times: when the line standing by has a time of day and it comes, the pop-up says it's time.
  const timePrompted = useRef(new Set<string>());
  useEffect(() => {
    const t = setInterval(() => {
      const k = posRef.current + 1, ln = linesRef.current[k]; if (!ln) return;
      const at = ln.kind === 'step' ? ln.lx.at : findTrack(showRef.current, ln.kind === 'cue' ? ln.cue.trackId : ln.track.id)?.at;
      const when = clockAt(at); if (when == null || Date.now() < when) return;
      const key = `${k}@${at}@${new Date().toDateString()}`; if (timePrompted.current.has(key)) return;
      if (ln.kind === 'cue' && k > 0) { const prev = linesRef.current[k - 1]; if (prev.kind === 'cue' && prev.cue.trackId === ln.cue.trackId) return; } // only a piece's first cue
      timePrompted.current.add(key); popUp(`It's ${at}`);
    }, 1000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Run line k of the running order and make it the show's place. */
  const [paused, setPaused] = useState<{ at: number; atP: number; play: boolean } | null>(null);
  const pausedRef = useRef(paused); useEffect(() => { pausedRef.current = paused; pausedFlag.current = !!paused; }, [paused]);
  /** Let go of a pause without restarting what it held (GO or Panic moves the show on from here). */
  const unfreeze = () => { thawTimers(); engine.thaw(); engine.house.frozen = false; player.showHold = false; side.dropHeld(); setPaused(null); };
  const runLine = useCallback((k: number, offset = 0, keepCues = false) => {
    const line = linesRef.current[k]; if (!line) return;
    // Whatever was counting down from before (a follow, a wait, a cue's auto-follow) is cancelled: the show goes on from here.
    // (`keepCues`: a piece's own Follow running a step while the piece plays on — its cues' timers are left alone.)
    cancel(stepTimer.current); if (!(keepCues && line.kind === 'step')) { cueTimers.current.forEach(cancel); cueTimers.current = []; }
    unfreeze(); setPopGo(null);
    setPos(k); setRan(k, Date.now() - offset * 1000); if (line.kind !== 'cue' && !offset) logGo(k); setShowStart((t) => t ?? Date.now());
    if (line.kind === 'step') {
      const lx = line.lx;
      if (!offset) { startStep(lx); void runStep(lx).then(() => settleFollow(lx)); followStep(lx); return; }
      // Part-way in: a house fade has that much less to go, an audio / video file starts from that point.
      startStep(lx, offset);
      const fade = lx.kind === 'house' ? lx.fade ?? showRef.current.house?.presets?.find((p) => p.id === lx.preset)?.fade ?? 0 : 0;
      void runStep(lx.kind === 'house' ? { ...lx, fade: Math.max(0, fade - offset) } : lx).then(() => { if (lx.kind !== 'audio' && lx.kind !== 'video') return; const P = stepPlayer(lx.id); if (P === player) player.seek(offset); else if (P) P.seek(P.start + offset); });
      followStep(lx, offset); return;
    }
    setRoRun(null);
    if (line.kind === 'cue') { goCue(line.cue.id); return; }
    // A piece with no cues: play its track (its follow goes on when it ends — or, counted from its start, from now).
    setActiveSong(line.track.id);
    if (line.track.autoNext != null && line.track.autoNextStart) { const sec = line.track.autoNext, tid = line.track.id; stepTimer.current = later(() => goOnRef.current(pieceLastLine(linesRef.current, tid)), sec * 1000); setRoRun({ lxId: null, pieceId: tid, at: Date.now(), len: 0, nextAt: Date.now() + sec * 1000, nextLen: Math.max(0.1, sec) }); }
    side.stop();   // a piece starting is a clean start for running-order sound
    { const tr = line.track; void player.load(tr).then(() => (player.track?.id === tr.id ? player.play() : undefined)).catch(() => notify('Press play — the browser blocked playback')); }
  }, [goCue, runStep, followStep, settleFollow, notify]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * Go on to the next line. GO goes on from where the show is. A Follow goes on from the line that set it (`from`) —
   * a piece's Follow from the piece's last line — so it carries through to what comes next even when the piece's own
   * cues have moved the show's place since; if the show has already got further than that, it goes on from there.
   */
  const goOn = useCallback((from: number, keepCues = false) => {
    cancel(stepTimer.current); setRoRun((r) => (r ? { ...r, nextAt: null } : r));
    const lines = linesRef.current;
    if (!lines.length) { notify('Nothing in the running order yet — add pieces and record cues on the Shows screen'); return; }
    // The pre-show checklist: the show can't start until every question is ticked.
    const prodNow = activeProduction(showRef.current);
    if (posRef.current < 0 && !runStarted.current && prodNow?.checklist?.some((c) => !c.done)) { notify('Tick the pre-show checklist first (Shows › Running order)'); return; }
    const k = followTarget(posRef.current, from);
    if (!lines[k]) { notify('End of the show'); return; }
    runLine(k, 0, keepCues);
  }, [notify, runLine]);
  const go = useCallback(() => {
    // GO goes on from where the show is. Pressed while a piece that has finished is counting down to its Follow, it
    // goes now to the same place the Follow would: the line after the piece.
    const ro = roRunRef.current;
    goOn(ro?.ended && ro.pieceId != null && ro.nextAt != null ? pieceLastLine(linesRef.current, ro.pieceId) : -1);
  }, [goOn]);
  useEffect(() => { goRef.current = go; goOnRef.current = goOn; }, [go, goOn]);
  // Run now (running order, phone): the show carries on from this line — the next GO and any follows run the lines
  // below it in order.
  const runFrom = useCallback((lx: LxChange) => {
    if (lx.kind === 'break') return;
    runStarted.current = true; cancel(stepTimer.current);
    const k = linesRef.current.findIndex((l) => l.kind === 'step' && l.lx.id === lx.id);
    if (k >= 0) { runLine(k); return; }
    startStep(lx); void runStep(lx).then(() => settleFollow(lx)); followStep(lx);
  }, [runLine, runStep, followStep]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What the next GO will do (for the GO panel): in words, its line number, and which step / piece / cue. */
  const peekNext = useCallback((): { label: string; n?: number; lx?: number; piece?: number | null; cue?: number } => {
    // A Follow that's counting down goes on from the line that set it: a piece's from the piece's last line (not to
    // its next cue), a step's from that step — so that is what's standing by.
    const from = roRun?.nextAt == null ? -1 : roRun.pieceId != null ? pieceLastLine(runLines, roRun.pieceId) : roRun.lxId != null ? runLines.findIndex((l) => l.kind === 'step' && l.lx.id === roRun.lxId) : -1;
    const line = runLines[followTarget(pos, from)];
    if (!line) return { label: 'End of the show' };
    if (line.kind === 'step') return { label: stepLabel(showRef.current, line.lx), n: line.n, lx: line.lx.id };
    if (line.kind === 'piece') return { label: `${line.track.name} (plays its track)`, n: line.n, piece: line.track.id };
    const c = line.cue, piece = findTrack(showRef.current, c.trackId)?.name;
    return { label: `Q${c.number}${c.name ? ' ' + c.name : ''}${piece ? ` · ${piece}` : ''}`, n: line.n, piece: c.trackId, cue: c.id };
  }, [runLines, pos, roRun]);
  /** Back to the top: the next GO starts the show from the beginning (checklist, pre-show…). */
  const toTop = useCallback(() => {
    cancel(stepTimer.current); cueTimers.current.forEach(cancel); cueTimers.current = [];
    runStarted.current = false; setPos(-1); ranAt.current = {}; ranWall.current = {}; setRoRun(null); setCurrentCue(null); setCueRun(null);
    if (player.track) { if (player.track.id < 0) player.eject(); else player.stop(); }   // a running-order video comes right off the screen
    side.stop(); stoppedSteps.clear(); calls.stop();
    notify('Back to the top — the next GO starts the show');
  }, [notify]);
  /**
   * Clear (next to Panic): a full backup of the show is saved first, quietly, to the showcontrol folder (Settings ›
   * Backups brings it back). Then the running order goes back to nothing run: every follow, wait and cue countdown is
   * cancelled, the green "done" marks and the current cue go, a pause is let go, the piece or step playing stops, and
   * everything picked on screen (timeline events, the open piece) is deselected. The lights stay where they are.
   */
  const clearAll = useCallback(() => {
    void fetch(`${bridgeBase()}/backup-now`, { method: 'POST' }).catch(() => {});
    cancel(stepTimer.current); cueTimers.current.forEach(cancel); cueTimers.current = [];
    unfreeze(); runStarted.current = false; setPos(-1); ranAt.current = {}; ranWall.current = {}; setRoRun(null); setCurrentCue(null); setCueRun(null); setPopGo(null); setTimerPop(null);
    if (player.track) { if (player.track.id < 0) player.eject(); else player.stop(); }   // a running-order video comes right off the screen
    side.stop(); stoppedSteps.clear(); calls.stop(); engine.flashClear();
    window.dispatchEvent(new Event('kinelight-clear'));
    notify('Cleared — a backup was saved first. The next GO starts from the top');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * The whole show as one timeline (what has run, what's running, what will follow by itself), for the GO panel's
   * tracker when you drag back and forth across lines.
   */
  const timelineNow = useCallback((pieceTime?: number): ProjItem[] => {
    const prod = activeProduction(showRef.current), ro = roRunRef.current, run = cueRunRef.current;
    const piece = player.track && player.track.id > 0 && player.media ? { id: player.track.id, at: Date.now() - ((pieceTime ?? player.time) - player.start) * 1000 } : null;
    const first = pausedRef.current ? null : ro?.nextAt ?? (run?.follow != null && run.nextId != null ? Date.now() + Math.max(0, run.due - (performance.now() - run.at) / 1000) * 1000 : null);
    return showTimeline(showRef.current, prod, linesRef.current, posRef.current, ranAt.current, first, piece);
  }, []);
  /**
   * Skip to a moment of the show (Date.now() ms), across as many lines as it takes. The line that should be live
   * then is worked out from every delay, wait, fade and file length (and, going back, from when each line really
   * ran); it becomes the show's place, part-way through as far as you skipped in: a piece's track plays from that
   * point (its cues and their follows from there too), a step's file from that point, a house fade or a wait with
   * that much gone. The house lights go to where they'd be at that moment.
   */
  const internalSeek = useRef(false);
  /** A skip made by the show itself (so it isn't taken as the operator skipping). */
  const mseek = (t: number) => { internalSeek.current = true; try { player.seek(t); } finally { internalSeek.current = false; } };
  /**
   * Everything is linked: skipping any one thing that plays (a piece on its timeline or its strip, an audio / video
   * step, from the phone…) moves the whole show by the same amount — the line that's live, the house lights part-way
   * through their fade, waits and follows — exactly as dragging the GO panel does.
   */
  function linkSeek(t: number, from: number) {
    const dt = t - from; if (Math.abs(dt) < 0.05) return;
    const tr = player.track; if (!tr) return;
    // The whole show moves by the same amount, as one clock: everything that has run is that much further back (or
    // forward), countdowns too. Then whatever should be live now is put right — the line, the house lights part-way
    // through a fade, a wait's or follow's time left — so repeated skips (, and . or the phone) always stay in step.
    const ms = dt * 1000;
    for (const k of Object.keys(ranAt.current)) ranAt.current[Number(k)] -= ms;
    setRoRun((r) => (r ? { ...r, at: r.at - ms, nextAt: r.nextAt != null ? r.nextAt - ms : null } : r));
    if (roRunRef.current) roRunRef.current = { ...roRunRef.current, at: roRunRef.current.at - ms, nextAt: roRunRef.current.nextAt != null ? roRunRef.current.nextAt - ms : null };
    seekShowWith(timelineNow(), Date.now(), false);
  }
  const seekShow = useCallback((target: number) => { seekShowWith(timelineNow(), target, true); }, [timelineNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const seekShowRef = useRef(seekShow); useEffect(() => { seekShowRef.current = seekShow; }, [seekShow]);
  /** `moveMedia` false: the sound / video has already been moved (the operator skipped it) — only the rest follows. */
  function seekShowWith(tl: ProjItem[], target: number, moveMedia: boolean) {
    if (!tl.length) return;
    const lines = linesRef.current, pos = posRef.current, cur = lines[pos];
    // (A little give, so landing right on the start of something — a skip back to 0:00 — counts as in it.)
    const live = [...tl].reverse().find((x) => x.start <= target + 120) ?? tl[0];
    if (live.k == null) return;
    const offset = Math.max(0, (target - live.start) / 1000);
    // Everything overlapping at that moment, not just the line that's live: a piece or an audio / video step still
    // playing under a later line, a house fade part-way through. Each is put back exactly where it would be.
    const stepOf = (x: ProjItem | null) => { const l = x?.k != null ? lines[x.k] : undefined; return l && l.kind === 'step' ? l.lx : undefined; };
    // Sound clips playing alongside, in players of their own, stay on the show's clock: each is moved to where it would
    // be at that moment, or stopped if it wouldn't be playing then (its line runs again when the show gets there).
    for (const id of side.ids()) {
      const P = side.get(id), it = [...tl].reverse().find((x) => x.kind === 'audio' && stepOf(x)?.id === id);
      if (!P || !it) continue;
      if (!playsAt(tl, it, target)) { side.stop(id); continue; }
      const to = Math.max(P.start, Math.min(Math.min(P.end, P.duration || it.len) - 0.05, P.start + offsetAt(it, target)));
      if (Math.abs(P.time - to) > 0.3) P.seek(to);
    }
    // What the main player should have at that moment: the latest piece or file still going then (a looping video goes
    // on until something else takes the screen) — leaving out the clips above.
    const aside = (x: ProjItem) => { const sid = x.kind === 'audio' ? stepOf(x)?.id : undefined; return sid != null && !!side.get(sid); };
    // (A clip that has been stopped since its line ran is not started again by a skip.)
    const gone = (x: ProjItem) => { const sx = stepOf(x); return !!sx && stoppedSteps.has(sx.id); };
    const media = [...tl].reverse().find((x) => playsAt(tl, x, target) && !aside(x) && !gone(x)) ?? null;
    const mOff = media ? offsetAt(media, target) : 0;
    const curTrack = cur ? (cur.kind === 'cue' ? cur.cue.trackId : cur.kind === 'piece' ? cur.track.id : null) : null;
    // 1. Still inside what's running, with nothing else changing: just move within it.
    if (live.kind === 'piece' && live.trackId != null && live.trackId === curTrack && player.track?.id === live.trackId && player.media) { if (moveMedia) mseek(Math.max(player.start, Math.min(player.end - 0.05, player.start + offset))); restoreHouse(tl, target); return; }
    // The operator skipped the playing piece back into it from a later line (a house change over its end, say): the
    // piece's own cues put the show's place back (afterSeek); the house lights follow.
    if (!moveMedia && live.kind === 'piece' && live.trackId != null && player.track?.id === live.trackId) {
      // A later line's countdown (the house change's follow, a wait) is dropped: those lines run again when the piece gets there.
      if (roRunRef.current?.lxId != null) { cancel(stepTimer.current); setRoRun(null); }
      restoreHouse(tl, target); return;
    }
    runStarted.current = true;
    // 2. The show's place: the line that's live, part-way in.
    const sameLine = live.k === pos || (live.kind === 'piece' && live.trackId === curTrack);
    if (sameLine && !moveMedia) { /* the line stays; only its countdown moves */ const lx = stepOf(live); if (lx) { startStep(lx, offset); followStep(lx, offset); } }
    else if (live.kind === 'piece' && live.trackId != null) runLine(live.k); // its first cue (loads the track); placed below
    else {
      const lx = stepOf(live);
      if (lx) {
        cancel(stepTimer.current); cueTimers.current.forEach(cancel); cueTimers.current = [];
        unfreeze(); setPos(live.k); setRan(live.k, Date.now() - offset * 1000); setCueRun(null);
        startStep(lx, offset); followStep(lx, offset);
        if (lx.kind === 'wait') notify(`Waiting ${Math.max(0, (lx.wait ?? 10) - offset).toFixed(1)} s…`);
      } else runLine(live.k, offset);
    }
    // 3. The sound / video that's playing at that moment (maybe from an earlier line), from that point.
    if (!moveMedia) { /* already where the operator put it */ }
    else if (!media) { if (player.track) player.stop(); }
    else if (media.kind === 'piece' && media.trackId != null) {
      const tr = findTrack(showRef.current, media.trackId);
      const land = () => { mseek(Math.max(player.start, Math.min(player.end - 0.05, player.start + mOff))); if (!player.playing) void player.play().catch(() => notify('Press play — the browser blocked playback')); };
      if (player.track?.id === media.trackId && player.media) land();
      else if (tr) { let tries = 0; if (media.k !== live.k) void player.load(tr); const wait = () => { if (player.track?.id === tr.id && player.media && (player.duration || 0) > 0) land(); else if (tries++ < 40) window.setTimeout(wait, 75); }; window.setTimeout(wait, 60); }
    } else {
      const lx = stepOf(media);
      if (lx?.media) {
        // (Run afresh, a sound clip goes into a player of its own if something else is in the main one.)
        const land = () => {
          const P = stepPlayer(lx.id); if (!P || !P.media) return;
          const to = Math.max(P.start, Math.min(Math.min(P.end, P.duration || lx.media!.duration || 0) - 0.05, P.start + mOff));
          if (P === player) mseek(to); else P.seek(to);
          if (!P.playing) void P.play().catch(() => {});
        };
        if (player.track?.id === -lx.id && player.media) land(); else void runStep(lx).then(land);
      }
    }
    // 4. The house lights as they'd be at that moment — part-way through a fade if one is going.
    restoreHouse(tl, target);
  }
  /** Put the house lights where they'd be at `target`: the last house change before it, part-way through its fade. */
  function restoreHouse(tl: ProjItem[], target: number) {
    const lines = linesRef.current, show = showRef.current, he = engine.house;
    const hs = tl.filter((x) => x.kind === 'house' && x.k != null && x.start <= target);
    const h = hs.at(-1); if (!h) return;
    const lxOf = (x: ProjItem) => { const l = lines[x.k!]; return l && l.kind === 'step' ? l.lx : undefined; };
    const lx = lxOf(h), pr = show.house?.presets?.find((p) => p.id === lx?.preset); if (!lx || !pr) return;
    const prevLx = hs.length > 1 ? lxOf(hs[hs.length - 2]) : undefined, prev = show.house?.presets?.find((p) => p.id === prevLx?.preset);
    const fade = lx.fade ?? pr.fade ?? 0, gone = (target - h.start) / 1000, frac = fade > 0 ? Math.min(1, gone / fade) : 1;
    // Already there (or that far through the same fade): leave it alone, so skipping doesn't make the house jump about.
    if (he.lastPreset?.id === pr.id && Math.abs(he.progress(pr.id) - frac) < 0.04) return;
    if (frac < 1) {
      // Part-way: the zones jump to where the fade has got to, then carry on for the rest of it.
      for (const z of show.house?.zones || []) { const to = pr.levels[z.id]; if (to == null) continue; const from = prev?.levels[z.id] ?? he.cur.get(z.id) ?? z.level; he.cur.set(z.id, from + (to - from) * frac); }
      houseGo(he, setShowState, show, pr.levels, Math.max(0.05, fade - gone));
    } else houseGo(he, setShowState, show, pr.levels, 0.5);
    he.lastPreset = { id: pr.id, at: performance.now() - gone * 1000, fade: fade * 1000 }; he.emit();
  }
  /** Step back one line of the running order, live (show mode ← / <): the previous cue snaps back, a step re-runs. */
  const backLine = useCallback(() => {
    cancel(stepTimer.current); cueTimers.current.forEach(cancel); cueTimers.current = [];
    const k = posRef.current - 1, line = linesRef.current[k];
    if (!line) { notify('At the top of the show'); return; }
    if (line.kind === 'cue') { goCue(line.cue.id, false); return; }
    setPos(k);
    // Going back before a piece stops its track.
    if (player.track && player.track.id > 0 && player.playing) player.stop();
    if (line.kind === 'step') { startStep(line.lx); void runStep(line.lx); return; }
    setRoRun(null); setActiveSong(line.track.id); void player.load(line.track);
  }, [goCue, runStep, notify]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pause holds everything that's moving on its own (the track, a step's audio / video, a follow's countdown);
  // press again to carry on. Escape stops it all where it is (the lights stay as they are).
  const pauseAll = useCallback(() => {
    // Pause holds everything that's running: follows, waits and cue delays, light fades and effects, house fades,
    // the piece or step that's playing, and the countdowns on screen (and on the phone / iPad).
    if (paused) {
      // The whole show's clock stood still while paused: everything moves on by the time it was held (or, for what
      // was set while paused — a skip — by the time since it was set), so nothing on the timeline jumps.
      const nowW = Date.now(), nowP = performance.now();
      const held = (setAt: number) => nowW - Math.max(paused.at, setAt), heldP = (setAt: number) => nowP - Math.max(paused.atP, setAt);
      thawTimers(); engine.thaw(); engine.house.frozen = false; player.showHold = false;
      if (engine.house.lastPreset) engine.house.lastPreset = { ...engine.house.lastPreset, at: engine.house.lastPreset.at + (nowP - paused.atP) };
      if (paused.play) void player.play().catch(() => {});
      side.resumeHeld();
      for (const k of Object.keys(ranAt.current)) { const n = Number(k); ranAt.current[n] += held(ranWall.current[n] ?? 0); ranWall.current[n] = nowW; }
      { const g = held(roRunWall.current); setRoRun((r) => (r ? { ...r, at: r.at + g, nextAt: r.nextAt != null ? r.nextAt + g : null } : r)); }
      { const g = heldP(cueRunWall.current); setCueRun((r) => (r ? { ...r, at: r.at + g } : r)); }
      { const g = held(timerPopWall.current); setTimerPop((t) => (t ? { ...t, startAt: t.startAt + g, endAt: t.endAt + g } : t)); }
      setPaused(null); notify('Carrying on'); return;
    }
    freezeTimers(); engine.freeze(); engine.house.frozen = true;
    const play = player.playing; if (play) { player.pause(); player.showHold = true; }
    side.holdAll();
    setPaused({ at: Date.now(), atP: performance.now(), play }); notify('Paused — press Pause again to carry on');
  }, [paused, notify]);
  /** Skip within what's running (GO panel timeline): the piece's track, or a step's audio / video. Lights chase to
   *  the new place and the follow is re-timed, so everything still works from there. */
  const seekNow = useCallback((frac: number) => {
    const tr = player.track; if (!tr || !player.media) return;
    const total = player.duration || tr.duration || 0; if (!total) return;
    player.seek(Math.max(player.start, Math.min(Math.min(total, player.end) - 0.05, frac * total)));
  }, []);
  /**
   * After a skip (from anywhere — the GO panel, a timeline, the phone), work out where the countdowns land now, so
   * the show still runs in time from the new place:
   * - a step's audio / video: its fill, and its follow (from the end, or from its start) counted from the new point;
   * - a piece: cue auto-follows from before are dropped; the cue that's live at the new point has its follow
   *   re-timed in track time (or runs now if it was skipped past), unless the timeline will run the next cue itself.
   */
  const afterSeek = useCallback((t: number): boolean | undefined => {
    const tr = player.track; if (!tr) return false;
    const total = player.duration || tr.duration || 0;
    // A piece whose Follow counts from its start: skipping re-times it from the new point — and skipping back into the
    // piece from a line that came after it (the house change it led to, say) puts the show back on the piece, so the
    // follow runs again when it gets there; skipping past the point runs it now.
    if (tr.id > 0) {
      const t0 = findTrack(showRef.current, tr.id), lines = linesRef.current;
      const k0 = lines.findIndex((l) => (l.kind === 'cue' && l.cue.trackId === tr.id) || (l.kind === 'piece' && l.track.id === tr.id));
      let k1 = k0; while (k1 + 1 < lines.length && lines[k1 + 1].kind === 'cue' && (lines[k1 + 1] as { cue: Cue }).cue.trackId === tr.id) k1++;
      if (t0 && k0 >= 0 && t0.autoNext != null && t0.autoNextStart && posRef.current >= k0) {
        const into = Math.max(0, t - player.start), due = t0.autoNext - into, startAt = Date.now() - into * 1000;
        cancel(stepTimer.current);
        if (due > 0) {
          if (posRef.current > k1) { setPos(lines[k0].kind === 'piece' ? k0 : k1); setCueRun(null); }
          setRan(k0, startAt);
          stepTimer.current = later(() => goOnRef.current(k1, true), due * 1000);
          const rr = { lxId: null, pieceId: tr.id, at: startAt, len: 0, nextAt: Date.now() + due * 1000, nextLen: Math.max(0.1, t0.autoNext) };
          setRoRun(rr); roRunRef.current = rr;
          if (lines[k0].kind === 'piece') { restoreHouse(timelineNow(), Date.now()); return true; }
        } else if (posRef.current <= k1) { goOnRef.current(k1, true); return true; }
      }
    }
    if (tr.id < 0) {
      const lx = activeProduction(showRef.current)?.lx?.find((x) => x.id === -tr.id); if (!lx) return;
      // Only while the show is still on this step (if it has already moved on, its follow has happened).
      const curLine = linesRef.current[posRef.current]; if (!curLine || curLine.kind !== 'step' || curLine.lx.id !== lx.id) return;
      setRoRun((r) => (r && r.lxId === lx.id ? { ...r, at: Date.now() - t * 1000 } : r));
      // (A looping video's follow counts from when it first started, wherever in the loop it is now: left as it is.)
      if (lx.follow == null || (lx.kind === 'video' && lx.loop)) return;
      const fol = lx.follow;
      const s = lx.followEnd === false ? Math.max(0, fol - t) : Math.max(0, total - t + fol);
      cancel(stepTimer.current);
      stepTimer.current = later(() => goOnRef.current(linesRef.current.findIndex((l) => l.kind === 'step' && l.lx.id === lx.id)), s * 1000);
      setRoRun((r) => (r ? { ...r, nextAt: Date.now() + s * 1000, nextLen: Math.max(0.1, lx.followEnd === false ? fol : total + fol) } : r));
      return;
    }
    cueTimers.current.forEach(cancel); cueTimers.current = [];
    const ev = [...(tr.events || [])].filter((e) => e.kind === 'cue' && e.ref != null && e.time <= t + 1e-6).sort((a, b) => a.time - b.time).at(-1);
    const cue = ev && cuesRef.current.find((c) => c.id === ev.ref);
    // Skipping back or forward moves the show with it (show mode, the GO panel, the phone and iPad): the line it's on
    // becomes the cue that's live at the new point (or just before the piece's first cue), so the cues before it
    // show as done and the ones after it as still to come.
    {
      const lines = linesRef.current;
      const k0 = lines.findIndex((l) => (l.kind === 'cue' && l.cue.trackId === tr.id) || (l.kind === 'piece' && l.track.id === tr.id));
      if (k0 >= 0 && lines[k0].kind === 'cue') {
        const kk = cue ? lines.findIndex((l) => l.kind === 'cue' && l.cue.id === cue.id) : -1;
        const np = kk >= 0 ? kk : k0 - 1;
        if (np !== posRef.current) {
          setPos(np); runStarted.current = true;
          for (let j = np + 1; j < lines.length && lines[j].kind === 'cue' && (lines[j] as { cue: Cue }).cue.trackId === tr.id; j++) delete ranAt.current[j];
          if (kk >= 0 && cue) { setRan(kk, Date.now()); setCurrentCue(cue.id); } else setCurrentCue(null);
          setCueRun(null);
        }
      }
    }
    if (!ev || !cue || cue.follow == null) return;
    // Is the next line a cue this timeline will run by itself? Then leave it to the timeline.
    const k = linesRef.current.findIndex((l) => l.kind === 'cue' && l.cue.id === cue.id), nxt = linesRef.current[k + 1];
    if (nxt && nxt.kind === 'cue' && (tr.events || []).some((e) => e.kind === 'cue' && e.ref === nxt.cue.id && e.time > t)) return;
    const len = Math.max((cue.delay || 0) + cue.fade, (cue.delayOut ?? cue.delay ?? 0) + (cue.fadeDown ?? cue.fade));
    const due = ev.time + (cue.followStart ? 0 : len) + cue.follow - t;
    cueTimers.current.push(later(() => goRef.current(), Math.max(0, due) * 1000));
  }, []);
  // Panic (Esc in show mode): stop everything moving by itself, stop the sound and release the lights (the cue
  // stack lets go over 3 s) — not a blackout, so GO simply starts again from here.
  // Once: everything fades out over 5 s. Pressed again straight away (a double tap): the fade speeds up to 1 s.
  const panicAt = useRef(0);
  const panicSound = useRef<{ v0: number; t0: number; dur: number; from: number; el: HTMLMediaElement } | null>(null);
  const escapeAll = useCallback(() => {
    const nowMs = performance.now(), fast = nowMs - panicAt.current < 700; panicAt.current = nowMs;
    const dur = fast ? 1 : 5;
    cancel(stepTimer.current); cueTimers.current.forEach(cancel); cueTimers.current = [];
    for (const sid of side.ids()) stoppedSteps.add(sid);
    side.fadeOutAll(dur);   // sound clips in players of their own fade out and stop too
    calls.stop();           // and a soundboard call that is playing stops
    engine.flashClear(); engine.overrideClear();    // and any flash or strobe button still held is let go
    // The picture goes too: the video wall fades to black with the sound and the lights, and a video (or sound) from the
    // running order is then taken off altogether — a piece stays loaded, so GO can carry on from here. The level the
    // wall had is kept for the next running-order video that doesn't set its own.
    const pic = player.track, wallNow = showRef.current.videoWall;
    const off = () => { if (pic && pic.id < 0 && player.track === pic) { stoppedSteps.add(-pic.id); player.eject(); } };
    let picFading = false, back: { id: number; level: number } | null = null;
    if (pic?.video && wallNow) {
      const from = wallFade.now(wallNow.brightness ?? 1);
      if (from > 0.001) {
        if (picBack.current == null) picBack.current = from;
        // (A piece gets its picture back when it is played on from here: see panicPic. On a double tap the level it had
        // before the first press is the one that's kept.)
        if (pic.id > 0) back = panicPic.current?.id === pic.id ? panicPic.current : { id: pic.id, level: from };
        panicPic.current = null; picFade.current++; window.clearInterval(vRamp.current.videoWall);
        picFading = wallTo(showRef.current, setShowState, 0, dur, { done: off });
      }
    }
    // The sound fades with the lights, then stops (a double tap carries on from where the fade has got to, faster).
    const el = player.media;
    if (el && (player.playing || panicSound.current)) {
      const prev = panicSound.current && panicSound.current.el === el ? panicSound.current : null;
      const v0 = prev ? prev.v0 : faded.of(el);
      panicSound.current = { v0, t0: nowMs, dur: dur * 1000, from: faded.of(el), el };
      const tick = () => {
        const ps = panicSound.current; if (!ps || ps.el !== el) return;
        const k = Math.min(1, (performance.now() - ps.t0) / ps.dur); faded.set(el, Math.max(0, ps.from * (1 - k)));
        if (k < 1) requestAnimationFrame(tick); else { player.pause(); faded.set(el, ps.v0); panicSound.current = null; if (!picFading) off(); if (back) panicPic.current = back; }
      };
      if (!prev) requestAnimationFrame(tick);
    } else { if (!picFading) off(); if (back) panicPic.current = back; }
    unfreeze(); setPopGo(null); setTimerPop(null); setRoRun(null); setPaused(null); setCueRun(null);
    // Release every light (no blackout): the cue stack lets go and the levels fade to nothing, effects stop.
    engine.fxFadeNext = dur; setEffectsState([]); cueBase.current = { prog: { levels: {}, vdim: {} }, effects: [] }; engine.startFade({ levels: {}, vdim: {} }, dur, (p) => setProgState(p), {}, true);
    notify(fast ? 'Panic — fading out fast (1 s)' : 'Stopped — cues released, fading out over 5 s (press again to speed it up). GO starts again from here');
  }, [notify]);
  const lightsBack = useCallback(() => { engine.setBlackoutFade(3); setBlackout(false); }, []);
  /** Move what's standing by up or down a line without running anything (show mode ↑ ↓). */
  const standby = useCallback((d: -1 | 1) => {
    cancel(stepTimer.current); setRoRun((r) => (r ? { ...r, nextAt: null } : r));
    // By running-order item (a step, or a whole piece), not by the cues inside pieces.
    const L = linesRef.current;
    const starts = L.map((l, i) => { const p = L[i - 1]; return l.kind !== 'cue' || !p || p.kind !== 'cue' || p.cue.trackId !== l.cue.trackId ? i : -1; }).filter((i) => i >= 0);
    if (!starts.length) return;
    const cur = starts.findIndex((i) => i >= posRef.current + 1);
    const at = cur < 0 ? starts.length : cur;
    const to = Math.max(0, Math.min(starts.length - 1, at + d));
    setPos(starts[to] - 1);
  }, []);
  /** Run a piece from its first line (as if the show had got there). */
  const runPiece = useCallback((trackId: number) => {
    const k = linesRef.current.findIndex((l) => (l.kind === 'cue' && l.cue.trackId === trackId) || (l.kind === 'piece' && l.track.id === trackId));
    if (k < 0) { notify('This piece has no cues or track yet'); return; }
    cancel(stepTimer.current); runStarted.current = true;
    runLine(k);
  }, [runLine, notify]);
  const back = useCallback(() => {
    const list = cuesRef.current;
    const i = list.findIndex((c) => c.id === currentCue);
    if (i <= 0) { notify('Already at the first cue'); return; }
    goCue(list[i - 1].id, false);
  }, [currentCue, goCue, notify]);
  const recordCue = useCallback((replaceId?: number, songId?: number | null, at?: number) => {
    // Record what's on stage. While busking, that's the busk: the whole stage (BUSK on) or the lights you've taken,
    // with the busk effects as the masters have them — so building it on the Busk page programs the show.
    const ids = showRef.current.fixtures.filter((f) => f.kind !== 'sfx').map((f) => f.id);
    const B = buskRef.current;
    const bake = (list: Effect[], own?: Set<number>) => list.flatMap((e) => {
      const lay = B.masters.layers[fxLayer(e)], k = B.masters.fx * (lay?.on ? lay.level : 0);
      if (e.off || k <= 0.001) return [];
      const fixtureIds = own ? e.fixtureIds.filter((id) => own.has(id)) : e.fixtureIds; if (!fixtureIds.length) return [];
      const sp = B.masters.speed;
      return [{ ...e, id: Date.now() + Math.floor(Math.random() * 1e6), fixtureIds, size: Math.min(fxCategory(e) === 'position' ? 2 : 1, e.size * B.masters.size * k), spread: Math.min(1, e.spread * B.masters.spread), ...(e.beats ? { beats: e.beats / sp } : { speed: e.speed * sp }) }];
    });
    let snap;
    if (B.live && B.on) snap = captureLook(showRef.current, B.prog, bake(B.effects), ids);
    else if (B.live && B.taken && engine.buskOwn.size) {
      const own = engine.buskOwn, live = engine.current();
      const prog = { levels: { ...live.levels, ...Object.fromEntries([...own].filter((id) => B.prog.levels[id]).map((id) => [id, B.prog.levels[id]])) }, vdim: { ...live.vdim, ...Object.fromEntries([...own].filter((id) => B.prog.vdim[id] != null).map((id) => [id, B.prog.vdim[id]])) } };
      const keep = effects.map((e) => ({ ...e, fixtureIds: e.fixtureIds.filter((id) => !own.has(id)) })).filter((e) => e.fixtureIds.length);
      snap = captureLook(showRef.current, prog, [...keep, ...bake(B.effects, own)], ids);
    } else { const src = captureSource(); snap = captureLook(showRef.current, src.prog, src.effects, ids); }
    const tracking = showRef.current.cueMode === 'tracking';
    // Recording live (REC on, track playing): the cue goes into the playing piece and onto its timeline right now.
    // Or placed at a chosen time (Control: REC on, click the bar).
    // Recording live (REC on and playing) keeps its own path, so it can drop cues one after another.
    const recLive = !replaceId && player.recording && player.playing && !!player.track;
    // Otherwise, with a piece loaded on the timeline, the new cue goes onto it at the playhead
    // (unless it's been asked for in a different piece, or with no piece).
    const onTimeline = !replaceId && at == null && !recLive && !!player.track && (songId === undefined || songId === player.track.id);
    const placed = !replaceId && !!player.track && (at != null || onTimeline);
    const live = placed || recLive;
    const when = placed ? (at ?? Math.round(player.time * 100) / 100) : player.time;
    const song = live ? player.track!.id : songId !== undefined ? songId : activeSong;
    const newId = Date.now();
    setShowState((s) => {
      const cues = s.cues || [];
      if (replaceId) {
        const old = cues.find((c) => c.id === replaceId);
        if (!old) return s;
        // The old version is kept in the cue's history. Tracking: only what changed is merged into the cue.
        let updated = withHistory(old);
        if (tracking) {
          const list = cuesRef.current, base = trackedState(list, list.findIndex((c) => c.id === replaceId));
          const add = pick({ ...snap, levels: snap.levels! }, changedFixtures(s, { levels: snap.levels!, vdim: snap.vdim || {}, effects: snap.effects || [] }, base));
          updated = { ...updated, levels: { ...updated.levels, ...add.levels }, vdim: { ...(updated.vdim || {}), ...add.vdim }, aims: { ...(updated.aims || {}), ...add.aims }, refs: { ...(updated.refs || {}), ...add.refs }, effects: effectsAfter(updated.effects || [], add), fixtureIds: [...new Set([...updated.fixtureIds, ...add.fixtureIds])] };
        } else updated = { ...updated, ...snap, levels: snap.levels! };
        // Looks are only ever recorded from Looks — updating a cue leaves them alone.
        return { ...s, cues: cues.map((c) => (c.id === replaceId ? updated : c)) };
      }
      // Numbers count within the song.
      const mine = cues.filter((c) => c.showId === s.activeShow && (c.trackId ?? null) === (song ?? null));
      const cur = mine.find((c) => c.id === currentCue);
      // Whole numbers only, and never one that's taken: on the timeline the cue goes in after the cue before it in
      // time; otherwise after the current cue, or at the end. The cues after it move up a number to make room.
      const evs = live ? (findTrack(s, song)?.events || []).filter((e) => e.kind === 'cue').map((e) => ({ t: e.time, c: mine.find((c) => c.id === e.ref) })).filter((x) => x.c) : [];
      const before = evs.filter((x) => x.t <= when).sort((a, b) => b.t - a.t)[0]?.c, after = evs.filter((x) => x.t > when).sort((a, b) => a.t - b.t)[0]?.c;
      const inOrder = pieceCues(cues, s.activeShow, song ?? null);
      const prevOf = (c: Cue) => { const i = inOrder.findIndex((x) => x.id === c.id); return i > 0 ? inOrder[i - 1].id : null; };
      const afterId = live && (before || after) ? (before ? before.id : prevOf(after!)) : cur ? cur.id : undefined;
      const { numbers: [number], bumps } = insertNumbers(cues, s.activeShow, song ?? null, afterId);
      // Recording a cue never makes a look — looks are only recorded on Looks.
      // Tracking: the new cue holds only the lights that differ from what the cues so far leave on stage.
      const own = tracking ? (() => { const list = cuesRef.current, base = trackedState(list, list.findIndex((c) => c.id === currentCue)); return pick({ ...snap, levels: snap.levels! }, changedFixtures(s, { levels: snap.levels!, vdim: snap.vdim || {}, effects: snap.effects || [] }, base)); })() : { ...snap, levels: snap.levels! };
      const cue: Cue = { id: newId, showId: s.activeShow, number, name: '', fade: 3, delay: 0, follow: null, trackId: song ?? null, ...own, levels: own.levels };
      setCurrentCue(cue.id);
      // Ask for its name, fade in and fade out (Enter saves and turns record mode off).
      setRecPop({ id: cue.id, number: cue.number, fade: cue.fade });
      return { ...s, cues: [...withNumbers(cues, bumps), cue] };
    });
    const songName = findTrack(showRef.current, song)?.name;
    if (placed) { player.recordAt(when, 'cue', newId); notify(`Cue added at ${smpte(when, player.track!.fps).slice(3)}${songName ? ` in ${songName}` : ''}`); return; }
    if (live) { player.record('cue', newId); notify(`Cue dropped on the timeline at ${player.time.toFixed(2)} s${songName ? ` in ${songName}` : ''}`); return; }
    notify(`${blindRef.current ? 'Blind: ' : ''}${replaceId ? (tracking ? 'Changes merged into the cue (tracking) — the old version is in its History' : 'Cue updated — the old version is in its History') : `Cue recorded${songName ? ` in ${songName}` : ''}${tracking ? ' (tracking: only what changed)' : ''}`}`);
  }, [effects, currentCue, activeSong, notify]);

  const recordLookShortcut = useCallback((name?: string, kind?: 'stage' | 'groups') => {
    // A stage look holds every light; a group look the selected ones (and remembers their groups).
    const asGroups = (kind ?? (liveSelection.length ? 'groups' : 'stage')) === 'groups' && liveSelection.length > 0;
    const scope = asGroups ? liveSelection : show.fixtures.filter((f) => f.kind !== 'sfx').map((f) => f.id);
    const src = captureSource();
    const snap = captureLook(show, src.prog, src.effects, scope);
    const n = show.looks.filter((l) => l.showId === show.activeShow).length + 1;
    const title = typeof name === 'string' && name.trim() ? name.trim() : `Look ${n}`;
    const covered = asGroups ? groupsCovered(show, scope) : null;
    const color = covered?.groupIds.length ? show.groups.find((g) => g.id === covered.groupIds[0])?.color || groupColors[n % groupColors.length] : groupColors[n % groupColors.length];
    const lookId = Date.now();
    setShowState((s) => ({ ...s, looks: [...s.looks, { id: lookId, showId: s.activeShow, name: title, color, fade: 2, scope: asGroups ? 'groups' : 'stage', ...(covered || {}), ...snap }] }));
    // With the tracking camera on, the look gets a photo of the stage once any fade has landed.
    takeLookPhotoSoon(lookId, engine.fading ? 2 : 0, () => setShowState((s) => ({ ...s, looks: s.looks.map((l) => (l.id === lookId ? { ...l, photo: true } : l)) })));
    notify(`${title} recorded — ${asGroups ? `group look, ${scope.length} light${scope.length > 1 ? 's' : ''}` : 'whole stage'}`);
  }, [liveSelection, show, effects, notify]);

  const saveNetwork = useCallback(async () => {
    try { await fetch(`${bridgeBase()}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(networkForm) }); notify(`${networkForm.protocol === 'sacn' ? 'sACN' : 'Art-Net'} settings saved`); refreshStatus(); }
    catch { notify('The Kinelight bridge isn\'t running — restart Kinelight to save output settings'); }
  }, [networkForm, notify, refreshStatus]);

  // Tempo: typed, halved/doubled, tapped or followed from the microphone. Each tap re-aligns the downbeat.
  const taps = useRef<number[]>([]);
  const tempo = show.tempo || { bpm: 120, anchor: 0 };
  const setBpm = useCallback((bpm: number) => setShowState((s) => {
    const t = s.tempo || { bpm: 120, anchor: 0 };
    const now = performance.now();
    const beat = ((now - t.anchor) / 60000) * t.bpm;
    const b = Math.max(30, Math.min(300, bpm));
    // keep the current beat phase so effects don't jump
    return { ...s, tempo: { bpm: b, anchor: now - ((beat % 1) * 60000) / b } };
  }), []);
  const tap = useCallback(() => {
    const now = performance.now();
    const list = taps.current.filter((t) => now - t < 2500);
    list.push(now);
    taps.current = list.slice(-8);
    if (list.length < 2) { setShowState((s) => ({ ...s, tempo: { bpm: s.tempo?.bpm || 120, anchor: now } })); return; }
    const gaps = list.slice(1).map((t, i) => t - list[i]).sort((a, b) => a - b);
    const median = gaps[Math.floor(gaps.length / 2)];
    const bpm = Math.max(30, Math.min(300, 60000 / median));
    setShowState((s) => ({ ...s, tempo: { bpm: Math.round(bpm * 10) / 10, anchor: now } }));
  }, []);

  const stopFiring = useCallback((id?: number) => {
    if (id == null) { engine.firing.clear(); engine.sfxStopPyro(); } else { engine.firing.delete(id); engine.firingCh.delete(id); }
    setFiringIds([...engine.firing, ...engine.firingCh.keys()]);
  }, []);
  const setArmed = useCallback((on: boolean) => {
    setSfxArmed(on); setSfxArmedAt(Date.now());
    engine.sfxArmed = on;
    if (!on) stopFiring();
    notify(on ? 'Pyro system ARMED — it disarms itself after 10 minutes' : 'Pyro system disarmed');
  }, [notify, stopFiring]);
  useEffect(() => { if (!sfxArmed) return; const t = setTimeout(() => setArmed(false), AUTO_DISARM_MS); return () => clearTimeout(t); }, [sfxArmed, sfxArmedAt, setArmed]);
  useEffect(() => { player.record('blackout', undefined, { on: blackout }); }, [blackout]);
  // Blackout always makes pyro safe.
  useEffect(() => { if (blackout && sfxArmed) setArmed(false); }, [blackout, sfxArmed, setArmed]);
  const pyroRec = useRef(new Map<number, { ev: number; start: number }>());
  const fire = useCallback((id: number, on: boolean) => {
    if (!on) {
      stopFiring(id);
      // While recording, the event lasts as long as FIRE was held.
      const rec = pyroRec.current.get(id);
      if (rec && player.track) { const d = Math.max(0.1, Math.round((player.time - rec.start) * 100) / 100); player.actions?.edit(player.track.id, (list) => list.map((e) => (e.id === rec.ev ? { ...e, duration: d } : e))); }
      pyroRec.current.delete(id);
      return;
    }
    const f = show.fixtures.find((x) => x.id === id);
    if (!f || !engine.sfxArmed || !engine.sfxArmedIds.has(id)) { notify('Arm the system and the device first'); return; }
    engine.firing.add(id); setFiringIds([...engine.firing]);
    const ev = player.record('pyro', id, { duration: 0.5 });
    if (ev) pyroRec.current.set(id, { ev, start: player.time });
    const cfg = sfxConfig(f);
    if (cfg.mode === 'pulse') setTimeout(() => stopFiring(id), cfg.pulseMs);
  }, [show.fixtures, notify, stopFiring]);
  // One circuit of a device (a switch pack's channel): held, or a pulse in pulse mode. Same arming rules as FIRE.
  const fireCh = useCallback((id: number, ch: number, on: boolean) => {
    const f = showRef.current.fixtures.find((x) => x.id === id); if (!f) return;
    const cfg = sfxConfig(f);
    if (!on) { const set = engine.firingCh.get(id); set?.delete(ch); if (set && !set.size) engine.firingCh.delete(id); setFiringIds([...engine.firing, ...engine.firingCh.keys()]); return; }
    if (!engine.sfxArmed || !engine.sfxArmedIds.has(id)) { notify('Arm the system and the device first'); return; }
    if (cfg.mode === 'pulse') { engine.sfxPulse(id, ch, ch === cfg.fireChannel ? cfg.fireValue : 255, cfg.pulseMs); return; }
    if (!engine.firingCh.has(id)) engine.firingCh.set(id, new Set());
    engine.firingCh.get(id)!.add(ch); setFiringIds([...engine.firing, ...engine.firingCh.keys()]);
  }, [notify]);
  const sfx = { armed: sfxArmed, armedAt: sfxArmedAt, armedIds: sfxArmedIds, firingIds, setArmed, toggleDevice: (id: number) => { setSfxArmedIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])); stopFiring(id); }, fire, fireCh };

  // Microphone beat follower (settings live in Settings → Audio & tempo).
  const [audioSettings, setAudioSettingsState] = useState<AudioSettings>(defaultAudio);
  const [listening, setListening] = useState(false);
  const beats = useRef<number[]>([]);
  useEffect(() => {
    follower.settings = loadAudioSettings();
    setAudioSettingsState(follower.settings);
    const off = follower.subscribe(() => setListening(follower.listening));
    follower.onBeat = (now) => {
      const st = follower.settings;
      // The mic only sets the tempo in Mic mode, or in Auto while no tempo-setting track is playing.
      if (st.source === 'manual' || st.source === 'track' || (st.source === 'auto' && player.drivingTempo)) return;
      const list = [...beats.current.filter((t) => now - t < 4000), now].slice(-9);
      beats.current = list;
      setShowState((s) => {
        const cur = s.tempo || { bpm: 120, anchor: 0 };
        if (st.lockBpm || list.length < 4) return { ...s, tempo: { bpm: cur.bpm, anchor: now } };
        const gaps = list.slice(1).map((t, i) => t - list[i]).sort((a, b) => a - b);
        const raw = 60000 / gaps[Math.floor(gaps.length / 2)];
        const bpm = foldBpm(raw, st.minBpm, st.maxBpm);
        const smooth = Math.abs(bpm - cur.bpm) > 8 ? bpm : cur.bpm * 0.7 + bpm * 0.3;
        return { ...s, tempo: { bpm: Math.round(smooth * 10) / 10, anchor: now } };
      });
    };
    if (follower.settings.autoStart) follower.start().catch(() => notify('Could not open the audio input — check microphone permission'));
    return () => { off(); follower.stop(); };
  }, [notify]);
  const setAudioSettings = useCallback((patch: Partial<AudioSettings>) => {
    const next = { ...follower.settings, ...patch };
    follower.settings = next; saveAudioSettings(next); setAudioSettingsState(next);
    if (patch.deviceId !== undefined) follower.restart().catch(() => notify('Could not open that input'));
    // Choosing a source that uses the mic turns it on; a track that's playing takes over straight away.
    if ((patch.source === 'mic' || patch.source === 'auto') && !follower.listening) follower.start().catch(() => notify('Microphone not available — allow microphone access for this page'));
    if (patch.source === 'track' || patch.source === 'auto') player.applyTempo();
  }, [notify]);
  const toggleListening = useCallback(async () => {
    if (follower.listening) { follower.stop(); return; }
    try { await follower.start(); notify('Following the beat from the audio input'); }
    catch { notify('Microphone not available — allow microphone access for this page'); }
  }, [notify]);

  // Hand the timecode player what it needs to run lights, and the latest version of the loaded track.
  useLayoutEffect(() => {
    player.actions = {
      midi: (t, v, edge) => replayMidi(t, v, edge),
      // A cue run by the timeline: its follow only matters when what comes next isn't another cue on this timeline
      // (e.g. the piece's last cue following on into the steps after it). Jumps (snap) are re-timed by afterSeek.
      cue: (id, snap) => {
        let follow = false;
        if (!snap) { const k = linesRef.current.findIndex((l) => l.kind === 'cue' && l.cue.id === id), nxt = linesRef.current[k + 1], tr = player.track; follow = !(nxt && nxt.kind === 'cue' && tr && (tr.events || []).some((e) => e.kind === 'cue' && e.ref === nxt.cue.id)); }
        goCue(id, follow, true, snap);
      },
      // Every piece starts (and ends) in a blackout: the stage before a piece's first cue is dark — no cue, no effects.
      // The cue position moves to just before the piece's first cue (so GO runs it); at a track's end it stays put.
      dark: (o = {}) => {
        // The end of a track (keep) lets the lights go but leaves a cue's follow running, so whatever follows the piece
        // (house lights, the next step or cue) still goes; loading or skipping back (not keep) cancels them.
        if (!o.keep) { cueTimers.current.forEach(cancel); cueTimers.current = []; }
        // Once it's dark, the lights get ready for what comes next (move in black): after a piece ends, for the next
        // piece's first cue; on loading a piece, for its first cue. Only if nothing has been run meanwhile.
        const list0 = cuesRef.current;
        // A piece loaded by hand (o.ready: its first cue): get ready for that cue, wherever the cue list is.
        const readyAt = o.ready != null ? list0.findIndex((c) => c.id === o.ready) : -1;
        const from = readyAt >= 0 ? readyAt - 1 : !o.keep && o.firstCue != null ? list0.findIndex((c) => c.id === o.firstCue) - 1 : list0.findIndex((c) => c.id === currentCueRef.current);
        const was = readyAt < 0 && !o.keep && o.firstCue != null ? (from >= 0 ? list0[from].id : null) : currentCueRef.current;
        // Loading a piece: the stage is already dark, so every light that can be got ready is put on its first cue's
        // colour, position and beam at once — nobody can see it, and GO (or the timeline's first cue, a moment into the
        // track) then only has to fade the lights up, with nothing left to swing or change colour on the way.
        // After a piece's end, they move over the usual Move in black time once the stage has gone dark.
        const preload = () => {
          // (A moment later: the cue position for the new piece has to be set first.)
          if (!o.keep || readyAt >= 0) { cueTimers.current.push(later(() => { if (currentCueRef.current === was && from >= -1) moveInBlackRef.current(null, from, 0); }, 60)); return; }
          cueTimers.current.push(later(() => { if (currentCueRef.current === was && from >= -1) moveInBlackRef.current(null, from); }, 400));
        };
        // The end of a piece: its effects stop where they are and the lights fade out as they are (effects still
        // chasing, or fading out on their own, made lights blink as they went dark); once dark, the effects go.
        const fading = o.keep && !o.snap, fxNow = engine.effects;
        if (fading && fxNow.length) engine.fxHeld = new Map();
        else { engine.fxFadeNext = 0; setEffectsState([]); }
        cueBase.current = { prog: { levels: {}, vdim: {} }, effects: [] };
        engine.startFade({ levels: {}, vdim: {} }, fading ? 1.5 : 0, (p) => {
          setProgState(p);
          if (fading && fxNow.length && engine.effects === fxNow) { engine.fxFadeNext = 0; setEffectsState([]); }
          preload();
        }, {}, true);
        if (!o.keep && o.firstCue != null) { const list = cuesRef.current, i = list.findIndex((c) => c.id === o.firstCue); if (i >= 0) setCurrentCue(i > 0 ? list[i - 1].id : null); }
      },
      seeked: (t, from) => { const handled = afterSeek(t); if (!internalSeek.current && !handled) linkSeek(t, from); },
      // A piece set to follow: when its track ends, wait its delay, then go on to the next by itself.
      ended: (t) => {
        // A step's file ended: pop up the next line if it's set to (and nothing follows on by itself).
        if (t.id < 0) { const c = linesRef.current[posRef.current]; if (c && c.kind === 'step' && c.lx.id === -t.id && c.lx.popNext) popUp(); }
        { const c = linesRef.current[posRef.current], tr0 = t.id > 0 ? findTrack(showRef.current, t.id) : undefined; if (tr0?.popNext && c && ((c.kind === 'cue' && c.cue.trackId === t.id) || (c.kind === 'piece' && c.track.id === t.id))) popUp(); }
        const cur = linesRef.current[posRef.current]; const here = cur && ((cur.kind === 'cue' && cur.cue.trackId === t.id) || (cur.kind === 'piece' && cur.track.id === t.id)); const tr = findTrack(showRef.current, t.id); if (here && tr?.autoNext != null && !tr.autoNextStart) { cancel(stepTimer.current); stepTimer.current = later(() => goOnRef.current(pieceLastLine(linesRef.current, tr.id)), Math.max(0, tr.autoNext) * 1000); setRoRun({ lxId: null, pieceId: tr.id, at: Date.now(), len: 0, nextAt: Date.now() + Math.max(0, tr.autoNext) * 1000, nextLen: Math.max(0.1, tr.autoNext), ended: true }); notify(`${tr.name} ended — next in ${tr.autoNext} s`); } },
      before: (firstId) => { const list = cuesRef.current, i = list.findIndex((c) => c.id === firstId); if (i > 0) goCue(list[i - 1].id, false, true, true); },
      look: (id) => fireLook(id), blackout: (on, fade) => { engine.setBlackoutFade(fade); setBlackout(on); }, fxStop: () => setEffectsState([]),
      // Video map / Video wall lanes: fade the mapping amount or the wall's opacity.
      // Sound lane: the loaded piece's own sound (its fade level — its slider and the output level still apply).
      sound: (to, secs) => { soundFade(player, to, secs, false, () => pausedFlag.current); },
      soundNow: () => (player.media ? faded.of(player.media as HTMLMediaElement) : 1),
      // Spotify lane: as a Spotify step.
      spotify: (sp) => { void fetch(`${bridgeBase()}/spotify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...sp, app: showRef.current.spotifyApp || 'Spotify' }) }).then((r) => r.json() as Promise<{ ok?: boolean; error?: string }>).then((j) => { if (!j.ok) notify(j.error || 'Spotify didn’t respond'); }).catch(() => notify('Spotify needs the Kinelight bridge on this Mac — restart Kinelight')); },
      videoLevelNow: (which) => (which === 'videoMap' ? showRef.current.videoMap?.amount ?? 0 : wallFade.now(showRef.current.videoWall?.brightness ?? 1)),
      videoLevel: (which, to, secs) => {
        window.clearInterval(vRamp.current[which]);
        const level = Math.max(0, Math.min(1, to));
        // The wall's level: the show is told where it is going and the fade runs outside the page (wallFade) — smooth on
        // the output, and the app isn't redrawn 25 times a second while a piece fades its wall. A Fade step's picture
        // fade gives way to the timeline's.
        // (A fade up at the top of a piece waits for the piece's video to be up on the screen output — see pictureWait.)
        if (which === 'videoWall') { picFade.current++; picBack.current = null; panicPic.current = null; const wait = pictureWait(secs > 0 && level > wallFade.now(showRef.current.videoWall?.brightness ?? 1), player.track?.id); wallTo(showRef.current, setShowState, level, Math.max(0, secs), { paused: () => pausedFlag.current || wait() }); return; }
        const put = (s: ShowState, v: number): ShowState => which === 'videoMap' ? (s.videoMap ? { ...s, videoMap: { ...s.videoMap, amount: v } } : s) : (s.videoWall ? { ...s, videoWall: { ...s.videoWall, brightness: v } } : s);
        const from = which === 'videoMap' ? showRef.current.videoMap?.amount ?? 0 : showRef.current.videoWall?.brightness ?? 1;
        const ms = Math.max(0, secs) * 1000, t0 = performance.now();
        if (!ms || Math.abs(from - level) < 0.001) { setShowState((s) => put(s, level)); return; }
        vRamp.current[which] = window.setInterval(() => {
          const k = Math.min(1, (performance.now() - t0) / ms);
          setShowState((s) => put(s, Math.round((from + (level - from) * k) * 1000) / 1000));
          if (k >= 1) window.clearInterval(vRamp.current[which]);
        }, 40);
      },
      // Stop effects with fades: with a length, the effects fade out and come back (still running underneath);
      // without one, they fade out and stop.
      // Effects events only ever override the cue stack while their pill lasts: stop (by an amount), pause, slow down
      // or speed up over the fade in, then back to how the cues have them over the fade out. Nothing is changed for good.
      fxStopEvent: (e) => {
        const fi = e.fadeIn || 0, fo = e.fadeOut || 0, len = e.duration && e.duration > 0 ? e.duration : 4;
        const act = e.fxAction || 'stop';
        if (act === 'stop') { engine.fadeFx(1 - Math.max(0, Math.min(1, e.amount ?? 1)), fi); setTimeout(() => engine.fadeFx(1, fo), len * 1000); return; }
        engine.setFxSpeed(act === 'pause' ? 0 : act === 'slow' ? 0.5 : 2, fi);
        setTimeout(() => engine.setFxSpeed(1, fo), len * 1000);
      },
      fxReset: () => { engine.fadeFx(1, 0); engine.setFxSpeed(1, 0); engine.fxRestart(); },
      pyro: (id, on) => fire(id, on),
      // A pyro-lane event: one device or a group. Pyro fires only if armed (no warning — the show keeps running);
      // smoke / haze / fans run at the event's level for its length, then stop (never latch).
      pyroEvent: (e, on) => {
        // Each chosen channel runs for its own length, timed in the engine (the 'off' call has nothing left to do).
        if (!on) return;
        for (const c of eventChannels(e, showRef.current)) {
          if (c.pyro && !(engine.sfxArmed && engine.sfxArmedIds.has(c.f.id))) continue;
          engine.sfxPulse(c.f.id, c.ch, c.value, c.dur * 1000);
        }
      },
      house: (presetId, fade) => { housePreset(engine.house, setShowState, showRef.current, presetId, fade ?? null); },
      currentSpots: () => showRef.current.tracking?.spots || [],
      currentEffects: () => effects,
      restoreEffects: (was) => setEffectsState(was as Effect[]),
      tempo: (bpm, anchor, jump) => { if (jump) engine.tempoJump(anchor); setShowState((s) => ({ ...s, tempo: { bpm, anchor } })); },
      // What the playing track's music is doing, straight to the engine every frame (BPM effects take their tempo from it).
      music: (m) => { engine.music = m; },
      edit: (trackId, fn) => setShowState((s) => mapTracks(s, (t) => (t.id === trackId ? { ...t, events: fn(t.events) } : t))),
      // A tracking event on the timeline: these lights now follow these people (not recorded again as a change).
      follow: (spots) => { replayingFollow.current = JSON.stringify(spots); setShowState((s) => ({ ...s, tracking: { ...(s.tracking || defaultTracking(s)), spots } })); },
    };
    player.tempoAllowed = () => follower.settings.source === 'auto' || follower.settings.source === 'track';
    player.lightsLate = () => (follower.settings.lightsLateMs || 0) / 1000;
    player.onStall = (text) => notify(text);
    // Sound clips in players of their own: the same messages, and a clip's own pop-up when it plays to its end.
    side.onStall = (text) => notify(text);
    side.onEnded = (id) => { const c = linesRef.current[posRef.current]; if (c && c.kind === 'step' && c.lx.id === id && c.lx.popNext) popUp(); };
    buskPresets.save = (list) => setShowState((s) => ({ ...s, buskPresets: list }));
    // Fault-finding: what the player looked like, kept in backups/media/kl-diag (the last 40 lines).
    player.onDiag = (d) => { try { const k = 'kinelight-play-diag'; const list = [...JSON.parse(sessionStorage.getItem(k) || '[]'), d].slice(-40); sessionStorage.setItem(k, JSON.stringify(list)); void fetch(`${bridgeBase()}/media/kl-diag`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(list, null, 1) }).catch(() => {}); } catch { /* ignore */ } };
    if (player.track) player.sync(findTrack(show, player.track.id));
    // A Video step's Loop switch changed while it plays: it takes effect straight away.
    { const tr = player.track; if (tr && tr.id < 0 && tr.video) { const lx = activeProduction(show)?.lx?.find((x) => x.id === -tr.id); if (lx && !!lx.loop !== player.loop) player.setLoop(!!lx.loop); } }
  });

  // Saving an analysed rehearsal (and number fixes made while replaying it) back to its piece.
  useEffect(() => {
    setAnalysisSaver(async (pieceId, a) => {
      const mediaId = await saveAnalysis(a);
      setShowState((s) => mapTracks(s, (t) => (t.id === pieceId ? { ...t, analysis: { mediaId, fps: a.fps, duration: a.duration, madeAt: a.madeAt, dancers: new Set(a.frames.flatMap((f) => f.p.map((r) => r[0]))).size, formations: a.formations, passes: a.passes || 1 } } : t)));
    });
  }, []);

  // REC on: putting lights on people (or taking them off) is recorded onto the loaded piece's timeline as a
  // Tracking event — at the playhead, whether the piece is playing or not.
  const replayingFollow = useRef('');
  const lastSpots = useRef('');
  useEffect(() => {
    const key = JSON.stringify(show.tracking?.spots || []);
    if (!ready) { lastSpots.current = key; return; }
    if (key === lastSpots.current) return;
    lastSpots.current = key;
    if (key === replayingFollow.current) { replayingFollow.current = ''; return; }
    if (!player.recording || !player.track) return;
    player.recordAt(player.time, 'follow', undefined, { spots: show.tracking?.spots || [] });
    notify(`Tracking recorded at ${smpte(player.time, player.track.fps).slice(3)} — see the Tracking lane`);
  }, [show.tracking?.spots, ready, notify]);

  // The calibration's corners are the stage's corners unless typed in: keep them the stage's real size.
  useEffect(() => {
    if (!ready) return;
    const fresh = stageCornersStale(show);
    if (fresh) { setShow((s) => (s.tracking ? { ...s, tracking: { ...s.tracking, stage: fresh } } : s)); notify(`Tracking now matches the ${show.stage.width} × ${show.stage.depth} m stage (it was set for the old size)`); }
  }, [ready, show.stage.width, show.stage.depth, show.tracking?.stage, show.tracking?.stageCustom]); // eslint-disable-line react-hooks/exhaustive-deps
  // Camera tracking → follow spots. The calibration follows the show; targets go straight to the output engine.
  const calStage = show.tracking ? JSON.stringify(calibrationStage(show.tracking)) : "";
  useEffect(() => { tracker.setCalibration(show.tracking?.img || null, calStage ? JSON.parse(calStage) : null); }, [show.tracking?.img, calStage]);
  // Cast size: the loaded piece's, else the general one.
  const activePiece = activeSong != null ? findTrack(show, activeSong) : null;
  const pieceCast = activePiece?.cast ?? activePiece?.analysis?.dancers;
  useEffect(() => { tracker.setCast(pieceCast ?? show.tracking?.cast ?? 0); }, [pieceCast, show.tracking?.cast]);
  // Live tracking guided by the piece's analysed rehearsal: who stood where at this moment of the piece.
  const priorId = activePiece?.analysis?.mediaId;
  useEffect(() => {
    if (!priorId) { tracker.setPrior(null); return; }
    let gone = false;
    const pieceId = activeSong;
    loadAnalysis(priorId).then((a) => {
      if (gone || !a?.frames.length) return;
      const fr = a.frames;
      tracker.setPrior(() => {
        if (!player.track || player.track.id !== pieceId) return [];
        const t = player.time; let lo = 0, hi = fr.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (fr[m].t < t) lo = m + 1; else hi = m; }
        if (Math.abs(fr[lo].t - t) > 1) return [];
        return fr[lo].p.map((r) => ({ id: r[0], x: r[1], z: r[2] }));
      });
    });
    return () => { gone = true; tracker.setPrior(null); };
  }, [priorId, activeSong]);
  useEffect(() => { tracker.setMasks(show.tracking?.masks, !!show.tracking?.maskInvert); }, [show.tracking?.masks, show.tracking?.maskInvert]);
  // The rehearsal check renumbered someone: lights following that dancer go with them.
  useEffect(() => {
    tracker.renamed = (from, to) => {
      setShowState((s) => (s.tracking?.spots.some((sp) => sp.personId === from) ? { ...s, tracking: { ...s.tracking!, spots: s.tracking!.spots.map((sp) => (sp.personId === from ? { ...sp, personId: to } : sp)) } } : s));
    };
    return () => { tracker.renamed = null; };
  }, []);
  useEffect(() => {
    const update = () => {
      const t = followTargets(showRef.current, tracker.people, engine.follow, tracker.groups);
      tracker.priority = followedPeople(showRef.current);
      engine.follow.clear();
      if (tracker.running) t.forEach((v, k) => engine.follow.set(k, v));
    };
    update();
    return tracker.subscribe(update);
  }, [show.tracking]);

  const histCount = () => { const h = hist.current; setHistN((x) => ({ undo: Math.max(0, h.pos), redo: Math.max(0, h.list.length - 1 - h.pos), v: x.v + 1 })); };
  /** Add the show as it is now to the history (if it changed in a way worth undoing). */
  const histCommit = (show: ShowState) => {
    const h = hist.current;
    const base = h.list[h.pos]?.show;
    if (!base) { h.list = [{ show, label: 'Opened', at: Date.now() }]; h.pos = 0; h.last = show; histCount(); return; }
    if (!meaningful(base, show)) { h.list[h.pos] = { ...h.list[h.pos], show }; h.last = show; return; }
    h.list = [...h.list.slice(0, h.pos + 1), { show, label: describeChange(base, show), at: Date.now() }];
    if (h.list.length > 120) h.list = [{ ...h.list[1], label: 'Earlier' }, ...h.list.slice(2)];
    h.pos = h.list.length - 1; h.last = show; histCount();
  };
  useEffect(() => {
    if (!ready) return;
    const h = hist.current;
    if (h.skip || !h.last) { h.skip = false; if (!h.list.length) histCommit(show); h.last = show; return; }
    window.clearTimeout(h.t);
    h.t = window.setTimeout(() => histCommit(show), 600);
  }, [show, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Jump to a point in the history (undo, redo and the History panel all come here). */
  const histJump = useCallback((to: number, say?: string) => {
    const h = hist.current; window.clearTimeout(h.t);
    if (showRef.current !== h.last) histCommit(showRef.current);
    if (to < 0 || to >= h.list.length || to === h.pos) return false;
    const e = h.list[to]; h.pos = to; h.skip = true; h.last = e.show;
    setShowState(e.show); histCount();
    if (say) notify(say);
    return true;
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps
  const undo = useCallback(() => {
    const h = hist.current; window.clearTimeout(h.t);
    if (showRef.current !== h.last) histCommit(showRef.current);
    const label = h.list[h.pos]?.label;
    if (!histJump(h.pos - 1, `Undone: ${label}`)) notify('Nothing to undo');
  }, [histJump, notify]); // eslint-disable-line react-hooks/exhaustive-deps
  const redo = useCallback(() => {
    const h = hist.current;
    if (!histJump(h.pos + 1, `Redone: ${h.list[h.pos + 1]?.label}`)) notify('Nothing to redo');
  }, [histJump, notify]);

  // Highlight: the selected lights dim to 50% (colour, gobo and everything else stay as they are). Stepping with ‹ ›
  // (N / ⇧N) puts the one you're on at 100% so you can work on it; pressing Highlight again puts the levels back
  // (keeping any other changes you made) and reselects what you had.
  const hiOn = useRef(false);
  /** Each light highlight has touched: its level before, and the level highlight last gave it. */
  const hiLevels = useRef(new Map<number, { was: number; set: number }>());
  const hiCur = useRef<number | null>(null);
  const hiSet = useRef<Fixture[]>([]);
  const stepPool = useRef<number[] | null>(null);
  const [highlightOn, setHighlightOn] = useState(false);
  /** Give these lights a level for the highlight, remembering their own level the first time. */
  const hiLevel = (p: Programmer, fs: Fixture[], v: number) => {
    for (const f of fs) { const m = hiLevels.current.get(f.id); hiLevels.current.set(f.id, { was: m ? m.was : getIntensity(f, p), set: v }); }
    return setIntensity(p, fs, v);
  };
  const toggleHighlight = useCallback(() => {
    if (hiOn.current) {
      hiOn.current = false; setHighlightOn(false);
      const touched = hiLevels.current; hiLevels.current = new Map(); hiCur.current = null;
      // Worked out here (not inside the state update, which React may run twice) from the latest programmer.
      {
        let q = progRef.current;
        for (const [id, { was, set }] of touched) {
          const f = showRef.current.fixtures.find((x) => x.id === id); if (!f) continue;
          // A level you changed yourself while highlighting stays; the ones highlight set go back.
          if (Math.abs(getIntensity(f, q) - set) < 0.003) q = setIntensity(q, [f], was);
        }
        progRef.current = q; setProgState(() => q);
      }
      const ids = hiSet.current.map((f) => f.id); hiSet.current = []; stepPool.current = null;
      if (ids.length) select(ids);
      notify('Highlight off'); return;
    }
    const sel = selectedFixturesRef.current;
    if (!sel.length) { notify('Select some lights to highlight'); return; }
    hiOn.current = true; hiSet.current = sel; hiCur.current = null; hiLevels.current = new Map();
    { const q = hiLevel(progRef.current, sel, 0.5); progRef.current = q; setProgState(() => q); }
    setHighlightOn(true); notify(`Highlight: ${sel.length} light${sel.length > 1 ? 's' : ''} at 50% — ‹ › puts one at full, Highlight again puts them back`);
  }, [notify, select]);
  // Next / previous light: steps through the lights one at a time (in fixture order, within what was selected when
  // you started stepping, or all of them). With Highlight on, the one you land on goes to 100%.
  const stepLight = useCallback((dir: 1 | -1 | 0) => {
    const all = [...showRef.current.fixtures].sort((a, b) => a.fid - b.fid).map((f) => f.id);
    if (dir === 0) { stepPool.current = null; return; }
    const sel = selectedFixturesRef.current.map((f) => f.id);
    if (!stepPool.current || (sel.length > 1 && sel.join() !== stepPool.current.join())) stepPool.current = sel.length > 1 ? all.filter((id) => sel.includes(id)) : all;
    const pool = stepPool.current; if (!pool.length) return;
    const at = sel.length === 1 ? pool.indexOf(sel[0]) : -1;
    const next = pool[at < 0 ? (dir > 0 ? 0 : pool.length - 1) : (at + dir + pool.length) % pool.length];
    select([next]);
    const f = showRef.current.fixtures.find((x) => x.id === next);
    if (hiOn.current && f) {
      const prevId = hiCur.current; hiCur.current = next;
      {
        let q = progRef.current;
        // The last one drops back: to 50% if it's one of the highlighted lights, otherwise to its own level.
        const prev = prevId != null && prevId !== next ? showRef.current.fixtures.find((x) => x.id === prevId) : undefined;
        const pm = prev && hiLevels.current.get(prev.id);
        if (prev && pm && Math.abs(getIntensity(prev, q) - pm.set) < 0.003) {
          if (hiSet.current.some((x) => x.id === prev.id)) q = hiLevel(q, [prev], 0.5);
          else { q = setIntensity(q, [prev], pm.was); hiLevels.current.delete(prev.id); }
        }
        q = hiLevel(q, [f], 1);
        progRef.current = q; setProgState(() => q);
      }
    }
    notify(`${f?.name || 'Light'}${f ? ` (${f.fid})` : ''} — ${pool.indexOf(next) + 1} of ${pool.length}`);
  }, [select, notify]);

  // Odd / even / thirds / halves: picks from the lights you had selected (pressing another pattern straight after
  // picks from the same lights again, not from the last pick).
  const patternMem = useRef<{ base: number[]; last: number[] }>({ base: [], last: [] });
  const selectPattern = useCallback((kind: Pattern) => {
    const now = selectedFixturesRef.current.map((f) => f.id), m = patternMem.current;
    const base = m.last.length && m.last.join() === now.join() ? m.base : now;
    if (!base.length) { notify('Select some lights first'); return; }
    const out = pickPattern(base, kind);
    patternMem.current = { base, last: out };
    select(out);
    notify(`${patternNames.find((x) => x[0] === kind)?.[1] || 'Selected'}: ${out.length} of ${base.length}`);
  }, [select, notify]);
  // Update: put what's changed back into the cue that's live (⇧Q), or into a look (U in the looks pop-up).
  const updateLive = useCallback(() => {
    const id = currentCueRef.current;
    if (id == null) { notify('No cue is live — press GO first, or Q to record a new one'); return; }
    recordCue(id);
  }, [recordCue, notify]);
  const updateLook = useCallback((id: number) => {
    const look = showRef.current.looks.find((l) => l.id === id); if (!look) return;
    const src = captureSource();
    const s0 = showRef.current;
    const ids = look.scope === 'groups' ? [...new Set([...(look.fixtureIds || []), ...s0.groups.filter((g) => (look.groupIds || []).includes(g.id)).flatMap((g) => g.fixtureIds)])] : s0.fixtures.map((f) => f.id);
    const snap = captureLook(s0, src.prog, src.effects, ids);
    setShow((s) => ({ ...s, looks: s.looks.map((l) => (l.id === id ? { ...l, ...snap } : l)) }));
    notify(`${look.name} updated${blindRef.current ? ' (from blind)' : ''}`);
  }, [setShow, notify]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show clock: from the first GO of the session (reset from the clock itself).
  const [showStart, setShowStart] = useState<number | null>(null);
  // Second-screen windows decide after loading (the server always renders the full app).
  const [screen, setScreen] = useState<'stage' | 'cues' | 'bottle' | null>(null);
  useEffect(() => { setScreen(screenMode); }, []);

  // Go to a cue by its number (J).
  const jumpToCue = useCallback(() => {
    const t = window.prompt('Go to cue number'); if (t == null || t.trim() === '') return;
    const n = Number(t.replace(',', '.')), q = cuesRef.current.find((c) => Math.abs(c.number - n) < 1e-6);
    if (!q) { notify(`No cue ${t}`); return; }
    goCueRef.current(q.id, false);
  }, [notify]);

  // Second screens follow this window live (same browser) through a BroadcastChannel.
  const chan = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const c = new BroadcastChannel('lumen-screens'); chan.current = c;
    if (screenMode) c.onmessage = (e) => { const d = e.data as { show: ShowState; prog: Programmer; blackout: boolean; current: number | null; effects: Effect[]; showStart: number | null }; if (d?.show) { setShowState(d.show); setProgState(d.prog); setBlackout(d.blackout); setCurrentCue(d.current); setEffectsState(d.effects || []); setShowStart(d.showStart ?? null); } };
    else c.onmessage = (e) => { if ((e.data as { hello?: boolean })?.hello) c.postMessage({ show: showRef.current, prog: progRef.current, blackout: engine.blackout, current: currentCueRef.current, effects: engine.effects, showStart: showStartRef.current }); };
    if (screenMode) c.postMessage({ hello: true });
    return () => { c.close(); chan.current = null; };
  }, []);
  const currentCueRef = useRef(currentCue); currentCueRef.current = currentCue;
  useEffect(() => {
    if (screenMode || !chan.current) return;
    const t = setTimeout(() => chan.current?.postMessage({ show, prog, blackout, current: currentCue, effects, showStart }), 60);
    return () => clearTimeout(t);
  }, [show, prog, blackout, currentCue, effects, showStart]);
  const showStartRef = useRef(showStart); showStartRef.current = showStart;

  const ctx: Kinelight = {
    show, setShow, prog: blind ? blindProg : prog, setProg, progDirty: blind ? Object.keys(blindProg.levels).length > 0 : progDirty,
    // Clear: throw away what's been set by hand in the programmer and deselect — whatever the cues are running stays.
    clearProgrammer: () => {
      if (blindRef.current) { setBlindProg(() => ({ levels: {}, vdim: {} })); setBlindEffects([]); select([]); notify('Blind programmer cleared'); return; }
      if (progDirty) { const b = cueBase.current; engine.cancelFade(); setProgState({ levels: { ...b.prog.levels }, vdim: { ...b.prog.vdim }, ...(b.prog.refs ? { refs: { ...b.prog.refs } } : {}) }); setEffectsState(b.effects); setProgDirty(false); engine.mibReady.clear(); }
      select([]); notify(progDirty ? 'Programmer cleared — the cues are still running' : 'Selection cleared');
    },
    selection: liveSelection, selectedFixtures, select, engine, stageEngine: blind ? blindEngine : engine, blind, setBlind, updateLook, updateLive, stepLight, selectPattern, openMenu, setPageMenu, openFixture: setFixtureWin, profiles, allProfiles, setProfiles, notify,
    fadeProg, presetFade, setPresetFade,
    theme, setTheme,
    undo, redo, canUndo: histN.undo > 0, canRedo: histN.redo > 0, highlightOn, toggleHighlight, jumpToCue,
    showClock: { start: showStart, reset: () => setShowStart(null) },
    go: setView, view, blackout, setBlackout, effects: blind ? blindEffects : effects, setEffects, status, outputOnline, networkForm, setNetworkForm, saveNetwork, refreshStatus, history, bridgeBase,
    stageMode, setStageMode, openPatch: (profile, preset) => setPatchFor({ profile, preset }), openProfileBuilder: (profile) => setBuilder({ profile: profile || null }),
    tempo, setBpm, tap, sfx,
    steps: { lines: runLines, pos, ranAt: ranAt.current, goneAt: ranWall.current, run: runFrom, runPiece, toTop, back: backLine, standby, lightsBack, seek: seekNow, pause: pauseAll, paused: !!paused, pausedAt: paused ? { wall: paused.at, perf: paused.atP } : null, escape: escapeAll, clear: clearAll, timeline: timelineNow, seekShow, goLog, clearGoLog: () => setGoLog([]), timerPop: timerPop ? { label: timerPop.label, startAt: roRun?.lxId === timerPop.lxId ? roRun.at : timerPop.startAt, endAt: roRun?.lxId === timerPop.lxId ? roRun.at + roRun.len * 1000 : timerPop.endAt } : null, stop: stopStep, playing: stepPlaying, alongside, ro: roRun, next: peekNext },
    audio: { settings: audioSettings, setSettings: setAudioSettings, listening, toggle: toggleListening },
    cues: { list: sortedCues, current: currentCue, go, back,
      clearAll: () => {
        // Every cue in this show goes (and its marks on the timelines); the lights let go of the last cue.
        const ids = new Set(sortedCues.map((c) => c.id)); if (!ids.size) return;
        cueTimers.current.forEach(cancel); cueTimers.current = [];
        setShowState((s) => mapTracks({ ...s, cues: (s.cues || []).filter((c) => !ids.has(c.id)) }, (t) => ({ ...t, events: t.events.filter((e) => !(e.kind === 'cue' && e.ref != null && ids.has(e.ref))) })));
        setCurrentCue(null); engine.cancelFade(); setProgState({ levels: {}, vdim: {} });
        notify(`Deleted ${ids.size} cue${ids.size === 1 ? '' : 's'} — Undo brings them back`);
      }, goTo: (id: number) => goCue(id, false), record: recordCue, stop: () => { cueTimers.current.forEach(cancel); cueTimers.current = []; }, song: activeSong, setSong: setActiveSong, run: cueRun },
    fireLook, recordLook: recordLookShortcut, openLooks: (record?: boolean) => setLooksOpen(record ? 'record' : 'list'),
    busk: {
      on: buskOn, fade: buskFade, prog: buskProg, effects: buskEffects,
      setProg: (fn) => { if (buskTouch === 'stage' && !buskOn && Object.keys(fn(buskProg).levels).length) { engine.buskManual = false; engine.buskTarget = 1; setBuskOn(true); } setBuskTake(true); setBuskProg((p) => takeOver(p, fn(p), engine.show?.fixtures || [], engine.current())); },
      setEffects: (fn) => {
        const next = fn(buskEffectsRef.current); buskEffectsRef.current = next; setBuskEffects(next); setBuskTake(true);
        if (buskTouch === 'stage' && !buskOn && next.length) { engine.buskManual = false; engine.buskTarget = 1; setBuskOn(true); }
        const ids = [...new Set(next.flatMap((e) => e.fixtureIds))];
        setBuskProg((p) => (ids.every((id) => p.levels[id]) ? p : takeOver(p, p, engine.show?.fixtures || [], engine.current(), ids)));
      },
      masters: buskMasters, setMasters: (fn) => setBuskMasters(fn), taken: buskTouch === 'lights' && buskTake, live: buskLive,
      remoteView: (v) => { clearTimeout(remoteBuskTimer.current); if (v === 'busk') { setRemoteBusk(true); remoteBuskTimer.current = window.setTimeout(() => setRemoteBusk(false), 7000); } else setRemoteBusk(false); },
      touch: buskTouch, setTouch: (m) => { setBuskTouch(m); try { localStorage.setItem('kinelight-busk-touch', m); } catch { /* ignore */ } },
      setFade: (s) => { setBuskFade(s); try { localStorage.setItem('kinelight-busk-fade', String(s)); } catch { /* ignore */ } },
      setOn: (on) => { engine.buskManual = false; engine.buskTarget = on ? 1 : 0; setBuskOn(on); if (!on) setBuskTake(false); notify(on ? `Busking — cues fade out over ${engine.buskFade} s` : `Back to the cues over ${engine.buskFade} s`); },
      // Dragging the fader: it sits where you put it; let go and it carries on to fully on or off.
      setLevel: (v, done) => { if (!done) { engine.buskManual = true; engine.buskLevel = Math.max(0, Math.min(1, v)); engine.buskTarget = engine.buskLevel; } else { engine.buskManual = false; const on = v >= 0.5; engine.buskTarget = on ? 1 : 0; setBuskOn(on); if (!on) setBuskTake(false); } },
    }, flash: (g, on, fadeOut) => engine.flashGroup(g, on, fadeOut), flashLights: (key, ids, on, fadeOut) => engine.flashLights(key, ids, on, fadeOut), strobeLights: (key, ids, on, rate) => engine.strobeLights(key, ids, on, rate),
  };

  const clipboard = useRef<{ f: Fixture; v: number[] } | null>(null);
  // Phone remote, OSC and MIDI all drive the show through the same commands.
  const ctxRef = useRef(ctx); ctxRef.current = ctx;
  // Right-click anywhere that doesn't have its own menu: the general menu. Text boxes keep the browser's own menu
  // (copy / paste text), and things with their own menu have already handled it.
  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input:not([type=checkbox]):not([type=range]):not([type=color]), textarea, select, [contenteditable="true"], .allow-native-menu')) return;
      { const own = pageMenuRef.current?.() || []; openMenu(e, navLabel(ctxRef.current.view), [...own, ...(own.length ? ['sep' as const] : []), ...generalMenu(ctxRef.current, { help: () => setHelp(true), search: () => setPalette(true) })]); }
    };
    window.addEventListener('contextmenu', onMenu);
    return () => window.removeEventListener('contextmenu', onMenu);
  }, [openMenu]);
  // The video output follows the wall's Video / Black switch and brightness from Control.
  useEffect(() => { outputs.wall = show.videoWall; wallFade.follow(show.videoWall?.brightness ?? 1); }, [show.videoWall]);
  // The Elgato Stream Deck + (USB): keys, touch strip and dials.
  useEffect(() => { if (!screenMode) deck.attach(() => ctxRef.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useAutosave(() => (screenMode ? null : { show: ctxRef.current.show, prog: ctxRef.current.prog, network: ctxRef.current.networkForm }), notify);
  useMediaSync(show, notify, !screenMode);
  // Busk presets are part of the show. Ones saved before that (kept in this browser) stay listed, and go into the
  // show the next time a preset is saved or deleted.
  useEffect(() => { if (ready && show.buskPresets) buskPresets.fromShow(show.buskPresets); }, [ready, show.buskPresets]);
  useRemoteLink(ctxRef, bridgeBase);
  // Bottle shows: only the window that sends to the lights runs them.
  useBottleRunner(ctxRef, !screenMode && !outputBlocked);
  const bottleAlert = useBottleAlert();
  useEffect(() => {
    const mac = (window as unknown as { kinelight?: { onBottle?: (cb: (a: string) => void) => void } }).kinelight;
    if (screenMode || !mac?.onBottle) return;
    mac.onBottle((a) => {
      const L = ctxRef.current;
      if (a === 'standby' || a === 'go' || a === 'complete') { void bottleMenuAction(a, L.notify); return; }
      if (a === 'screen') { openBottleScreen(L.notify); return; }
      L.go('bottle');
      if (a === 'schedule' || a === 'create' || a === 'settings' || a === 'lock') setTimeout(() => askBottlePage(a), 50);
    });
  }, []);
  usePeerLink(ctxRef, bridgeBase);
  useMidi(ctxRef);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === 'k') { e.preventDefault(); setPalette((p) => !p); return; }
      const t = e.target as HTMLElement;
      // Typing in a text field is left alone; checkboxes and sliders still let shortcuts through.
      const typing = t && ((t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'color'].includes((t as HTMLInputElement).type)) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (typing) return;
      if (t?.tagName === 'INPUT' && e.code === 'Space') return;
      if (document.querySelector('.dialog-backdrop')) { if (e.key === 'Escape') setHelp(false); return; }
      const live = view === 'control' || view === 'stage';
      const sel = selectedFixtures;
      if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); setView('settings'); return; }
      if ((e.metaKey || e.ctrlKey) && k === 'a' && live) { e.preventDefault(); select(show.fixtures.filter((f) => f.position && f.kind !== 'sfx').map((f) => f.id)); return; }
      if ((e.metaKey || e.ctrlKey) && k === 'g' && sel.length) {
        e.preventDefault();
        setShowState((s) => ({ ...s, groups: [...s.groups, { id: Date.now(), name: `Group ${s.groups.length + 1}`, color: groupColors[s.groups.length % groupColors.length], fixtureIds: sel.map((f) => f.id), master: 1 }] }));
        notify(`Group made from ${sel.length} fixtures`); return;
      }
      if ((e.metaKey || e.ctrlKey) && e.altKey && (k === 'z' || e.code === 'KeyZ')) { e.preventDefault(); setHistoryOpen((o) => !o); return; }
      if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if ((e.metaKey || e.ctrlKey) && k === 'y') { e.preventDefault(); redo(); return; }
      // ⌘C / ⌘V: copy the first selected light's settings, paste onto the selection (same model: everything; others: brightness and colour).
      if ((e.metaKey || e.ctrlKey) && k === 'c' && sel.length) { e.preventDefault(); clipboard.current = { f: sel[0], v: [...(engine.current().levels[sel[0].id] || [])] }; notify(`Copied ${sel[0].name}`); return; }
      if ((e.metaKey || e.ctrlKey) && k === 'v' && sel.length && clipboard.current) {
        e.preventDefault();
        const src = clipboard.current, same = sel.filter((f) => f.model === src.f.model && f.channels === src.f.channels), other = sel.filter((f) => !same.includes(f));
        setProg((p) => {
          let n = editFixtures(p, same, (_f, v) => { src.v.forEach((x, i) => { v[i] = x; }); });
          const level = getIntensity(src.f, { levels: { [src.f.id]: src.v }, vdim: {} });
          if (other.length) n = setIntensity(n, other, level);
          return n;
        });
        notify(`Pasted onto ${sel.length} light${sel.length > 1 ? 's' : ''}${other.length ? ` (${other.length} other model${other.length > 1 ? 's' : ''}: brightness only)` : ''}`); return;
      }
      // ⌥1 … ⌥0 jump to each screen (the same order as the menu).
      if (e.altKey && !e.metaKey && !e.ctrlKey && /^Digit[0-9]$/.test(e.code)) {
        const n = Number(e.code.slice(5)), item = nav[n === 0 ? 9 : n - 1];
        if (item) { e.preventDefault(); setView(item[0]); }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // While the show is running, , and . (⇧ for 5 s) skip the whole show back and forth — whatever is on the
      // timeline: a piece, an audio / video file, a house fade, a wait, a timer — and everything stays in step.
      if ((e.key === ',' || e.key === '.' || e.key === '<' || e.key === '>') && posRef.current >= 0 && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        seekShowRef.current(Date.now() + (e.key === ',' || e.key === '<' ? -1 : 1) * (e.shiftKey ? 5 : 1) * 1000);
        return;
      }
      // The loaded piece's track works from every screen: P play / pause, , and . nudge (⇧ bigger), Home to the start.
      if (player.media && (k === 'p' || e.key === ',' || e.key === '.' || e.key === '<' || e.key === '>' || e.key === 'Home')) {
        e.preventDefault();
        if (k === 'p') { if (player.playing) player.pause(); else player.play().catch(() => notify('Press play — the browser blocked playback')); }
        else if (e.key === 'Home') player.seek(player.start);
        else player.seek(player.time + (e.key === ',' || e.key === '<' ? -1 : 1) * (e.shiftKey ? 5 : 1));
        return;
      }
      if (k === 'p' || e.key === ',' || e.key === '.') { notify('Load a piece first — “Load from show” on Control'); return; }
      // R: record on / off for the loaded piece (then GO or Q drops cues while it plays; on Control, click the bar).
      if (k === 'r') {
        if (!player.track) { notify('Load a piece first — “Load from show” on Control'); return; }
        player.setRecording(!player.recording);
        notify(player.recording ? (view === 'control' ? 'REC on — click the bar to add a cue there, or play and press GO' : 'REC on — play the track and press GO (space) to drop cues') : 'REC off');
        return;
      }
      // Video wall: V switches between the piece's video and black.
      if (k === 'v' && show.videoWall) { setShowState((s) => (s.videoWall ? { ...s, videoWall: { ...s.videoWall, mode: s.videoWall.mode === 'black' ? 'video' : 'black' } } : s)); notify(show.videoWall.mode === 'black' ? 'Video wall: video' : 'Video wall: black'); return; }

      // Delete / Backspace: release on Control; take off stage on Stage; remove from the show on Patch (press twice).
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (view === 'control' || (view !== 'stage' && view !== 'patch')) {
          if (e.shiftKey) { setProg((p) => release(p, show.fixtures)); notify('Everything released to home'); return; }
          if (!sel.length) { notify('Nothing selected to release — ⇧Delete releases everything'); return; }
          setProg((p) => release(p, sel)); notify(`Released ${sel.length} fixture${sel.length > 1 ? 's' : ''}`); return;
        }
        if (!sel.length) return;
        const what = view === 'stage' ? 'take off the stage' : 'delete from the show';
        if (!confirmDelete.current || Date.now() - confirmDelete.current > 2500) { confirmDelete.current = Date.now(); notify(`Press Delete again to ${what}: ${sel.length} fixture${sel.length > 1 ? 's' : ''}`); return; }
        confirmDelete.current = 0;
        const ids = sel.map((f) => f.id);
        if (view === 'stage') { setShowState((s) => ({ ...s, fixtures: s.fixtures.map((f) => (ids.includes(f.id) ? { ...f, position: null, trussId: null } : f)) })); notify(`${ids.length} taken off the stage`); }
        else { setShowState((s) => ({ ...s, fixtures: s.fixtures.filter((f) => !ids.includes(f.id)), groups: s.groups.map((g) => ({ ...g, fixtureIds: g.fixtureIds.filter((x) => !ids.includes(x)) })) })); select([]); notify(`${ids.length} fixture${ids.length > 1 ? 's' : ''} deleted`); }
        return;
      }
      if (e.key === '?') { setHelp(true); return; }
      if (k === 'b') setBlackout((b) => !b);
      if (k === 't') tap();
      if (k === 'g') go();
      if (k === 'u') { toggleHighlight(); return; }
      if (k === 'n') { stepLight(e.shiftKey ? -1 : 1); return; }
      if (k === 'q' && e.shiftKey) { updateLive(); return; }
      if (k === 'j') { jumpToCue(); return; }
      if (e.code === 'Space') { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.(); if (e.shiftKey) back(); else go(); }
      if (e.key === 'Escape') select([]);
      if (/^Digit[1-9]$/.test(e.code) && live) { const g = show.groups[Number(e.code.slice(5)) - 1]; if (g) select(g.fixtureIds, e.shiftKey ? 'add' : 'replace'); }
      if (!sel.length) {
        if (k === 'l') { setLooksOpen('list'); return; }
        if (k === 'q') recordCue();
        return;
      }
      if (k === 'f') { setProg((p) => setIntensity(p, sel, 1)); notify('Full'); }
      if (k === 'o') { setProg((p) => setIntensity(p, sel, 0)); notify('Out'); }
      if (k === 'h') { setProg((p) => setIntensity(p, sel, 0.5)); notify('Half'); }
      if (k === 'l') { setLooksOpen('list'); return; }
      if (k === 'q') recordCue();
      // Arrow keys nudge pan / tilt of the selected movers (⇧ for bigger steps).
      if (e.key.startsWith('Arrow')) {
        const movers = sel.filter((f) => caps(f).hasPosition);
        if (!movers.length) return;
        e.preventDefault();
        const step = e.shiftKey ? 0.02 : 0.004;
        const dp = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dt = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        setProg((p) => editFixtures(p, movers, (f, v) => {
          const pt = getPanTilt(f, { levels: { [f.id]: v }, vdim: {} });
          const c = caps(f);
          const P = Math.round(Math.max(0, Math.min(1, pt.pan + dp)) * 65535), T = Math.round(Math.max(0, Math.min(1, pt.tilt + dt)) * 65535);
          v[c.pan] = P >> 8; if (c.panFine >= 0) v[c.panFine] = P & 255;
          v[c.tilt] = T >> 8; if (c.tiltFine >= 0) v[c.tiltFine] = T & 255;
        }));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [view, show.fixtures, show.groups, show.videoWall, select, tap, go, back, selectedFixtures, setProg, notify, recordCue, recordLookShortcut, undo, redo, toggleHighlight, jumpToCue, stepLight, updateLive]);

  // A piece with a rehearsal video: when it's loaded, the tracker follows that video automatically (unless the
  // live camera is on — that's never switched off by loading a piece).
  const autoRehearsal = useRef<number | null>(null);

  useEffect(() => player.subscribe(() => {
    const t = player.track ? findTrack(showRef.current, player.track.id) : null;
    const id = t?.rehearsal ? t.id : null;
    if (id === autoRehearsal.current) return;
    autoRehearsal.current = id;
    if (id == null || (tracker.running && tracker.source === 'camera')) return;
    void startRehearsalTracking(showRef.current).then((ok) => { if (ok) notify(`Tracker following ${t!.name}'s rehearsal video`); }).catch(() => {});
  }), [notify]);

  const showName = show.shows.find((s) => s.id === show.activeShow)?.name || 'Show';
  const liveNodes = (status?.settings.nodes || networkForm.nodes || []).filter((n) => n.enabled !== false);
  const nodeSummary = liveNodes.length > 1 ? `Sending to ${liveNodes.length} nodes` : liveNodes[0] ? `${liveNodes[0].protocol === 'sacn' ? 'sACN' : 'Art-Net'} → ${liveNodes[0].send === 'unicast' && liveNodes[0].ip ? liveNodes[0].ip : liveNodes[0].send === 'multicast' ? 'multicast' : 'broadcast'}` : `Sending to ${status?.interfaces[0]?.address || 'this computer'}`;
  const noLayout = show.fixtures.filter(hasNoLayout);
  // Group faders at 0 multiply their lights to nothing: say so (once per set of faders), with a one-tap fix.
  const placedIds = new Set(show.fixtures.filter((f) => f.kind !== 'sfx').map((f) => f.id));
  const allDown = show.groups.filter((g) => g.master < 0.02 && g.fixtureIds.some((id) => placedIds.has(id)));
  const selDown = allDown.filter((g) => g.fixtureIds.some((id) => selection.includes(id)));
  const everyLightDown = placedIds.size > 0 && [...placedIds].every((id) => allDown.some((g) => g.fixtureIds.includes(id)));
  const downList = everyLightDown ? allDown : selDown;
  const downKey = downList.map((g) => g.id).join(',');
  const downGroups = downKey && downOk !== downKey && (view === 'control' || view === 'busk') ? downList : [];
  const fullBleed = view === 'control' || view === 'stage' || view === 'busk';
  // The menu tucks away on Control to give the stage the room; ☰ brings it back, the pin keeps it.
  const [liveOn, setLiveOn] = useState(() => { try { return localStorage.getItem('lumen-live-preview') === '1'; } catch { return false; } });
  const toggleLive = () => setLiveOn((v) => { try { localStorage.setItem('lumen-live-preview', v ? '0' : '1'); } catch { /* ignore */ } return !v; });
  const canPreview = ready && view !== 'control' && view !== 'stage' && view !== 'tracking' && view !== 'start';
  const preview = canPreview && liveOn;

  // ?screen=bottle: the bottle shows' graphics for the video output (it follows the bridge, not this window).
  if (screen === 'bottle') return <BottleScreen />;
  if (screen) return <LumenContext.Provider value={ctx}>{ready ? <Locked feature="video_wall"><SecondScreen mode={screen} /></Locked> : <div className="loading">Loading…</div>}</LumenContext.Provider>;

  return (
    <LumenContext.Provider value={ctx}>
      <main className={'app-shell' + (showKeys ? ' show-keys' : '')}>
        <aside className="rail">
          <div className="brand-mark" title="Kinelight"><Zap size={18} /><span>Kinelight</span></div>
          <nav>{railOrder.map((entry) => {
            const item = (key: ViewKey, sub = false) => {
              const n = nav.find((x) => x[0] === key)!, [, label, Icon] = n, i = nav.indexOf(n);
              const locked = !!viewFeature[key] && !!licence && !licence.can(viewFeature[key]!);
              return <button key={key} className={'rail-item' + (sub ? ' rail-sub' : '') + (view === key ? ' active' : '') + (locked ? ' locked' : '')} onClick={() => setView(key)} aria-label={locked ? `${label} (Kinelight Pro)` : label} aria-current={view === key ? 'page' : undefined} title={`${label}${locked ? ' — Kinelight Pro' : ''}${i < 10 ? ` (⌥${(i + 1) % 10})` : ''}`}><Icon size={sub ? 15 : 18} />{locked && <Lock size={10} className="rail-lock" />}<span>{railLabel[key] || label}</span></button>;
            };
            if (typeof entry === 'string') return item(entry);
            const g = entry, Icon = g.icon, here = g.items.includes(view), open = railOpen === g.group || (railOpen == null && here);
            return <div key={g.group} className={'rail-group' + (open ? ' open' : '') + (here ? ' here' : '')}>
              <button className={'rail-item rail-head' + (here && !open ? ' active' : '')} onClick={() => setRailOpen(open ? '' : g.group)} aria-expanded={open} title={`${g.label}: ${g.items.map((k) => navLabel(k)).join(', ')}`}><Icon size={18} /><span>{g.label}<ChevronDown size={10} className="rail-chev" /></span></button>
              {open && g.items.map((k) => item(k, true))}
            </div>;
          })}</nav>
          <button className="rail-item rail-help" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts"><Keyboard size={17} /><span>Keys</span></button>
          <button className="rail-item rail-k" onClick={() => setPalette(true)} aria-label="Command palette"><Command size={17} /><span>⌘K</span></button>
          <button className={'rail-item rail-acct' + (view === 'account' ? ' active' : '')} onClick={() => setView('account')} aria-label="Account" aria-current={view === 'account' ? 'page' : undefined} title={licence?.status?.valid ? `Account — ${licence.status.plan || 'Kinelight'}` : 'Account — sign in'}><CircleUserRound size={18} /><i className={'acct-dot ' + (licence?.status?.valid ? 'ok' : 'warn')} /><span>Account</span></button>
        </aside>
        <section className="workspace">
          <PeerBanner />
          <PermissionsSetup />
          <header className="topbar">
            <div className="breadcrumbs">
              <strong>{navLabel(demo && view === 'start' ? 'control' : view)}</strong>
              <span className="show-name">{showName}</span>
              <label className="preset-fade" title="When you click a saved colour, position or beam preset, the lights fade to it over this time">
                <span>Preset fade</span>
                <select value={presetFade} onChange={(e) => setPresetFade(Number(e.target.value))} aria-label="Preset fade time">
                  {[0, 1, 2, 3, 5].map((n) => <option key={n} value={n}>{n ? `${n} s` : 'Snap'}</option>)}
                </select>
              </label>
              {liveSelection.length > 0 && <em className="sel-pill">{liveSelection.length} selected <button onClick={() => select([])} aria-label="Clear selection">×</button></em>}
            </div>
            <div className="top-actions">
              <div className="undo-pair">
                <button onClick={undo} disabled={!histN.undo} title="Undo (⌘Z)" aria-label="Undo"><Undo2 size={15} /></button>
                <button onClick={redo} disabled={!histN.redo} title="Redo (⇧⌘Z)" aria-label="Redo"><Redo2 size={15} /></button>
                <button onClick={() => setHistoryOpen((o) => !o)} className={historyOpen ? 'on' : ''} title="History — go back to any point (⌥⌘Z)" aria-label="History" aria-expanded={historyOpen}><HistoryIcon size={15} /></button>
              </div>
              {historyOpen && <HistoryPanel list={hist.current.list} pos={hist.current.pos} onJump={(i) => histJump(i, `Back to: ${hist.current.list[i]?.label} (${ago(hist.current.list[i]?.at)})`)} onClose={() => setHistoryOpen(false)} />}
              <TempoWidget />
              {sfxArmed && <button className="armed-pill" onClick={() => setView('sfx')}>PYRO ARMED</button>}
              {effects.length > 0 && <span className="fx-pill">{effects.length} effect{effects.length > 1 ? 's' : ''} running</span>}
              <button className={'top-blackout' + (blackout ? ' on' : '')} onClick={() => setBlackout(!blackout)} title="Blackout (B)" aria-pressed={blackout}><Power size={14} />{blackout ? 'BLACKOUT' : 'Live'}</button>
              {demo ? <button className="network-pill" onClick={() => licence?.open('/pricing')} title="The demo doesn’t send to the lights — subscribe to connect your rig">
                <span className="pulse offline" />
                <span><strong>Demo</strong><small>Lights output is off</small></span>
              </button> : <button className="network-pill" onClick={() => setView('network')}>
                <span className={'pulse ' + (outputOnline && !outputBlocked ? '' : 'offline')} />
                <span><strong>{!outputOnline ? 'Lights not connected' : outputBlocked ? 'Another window has the lights' : 'Lights connected'}</strong><small>{!outputOnline ? 'Click to set up output' : outputBlocked ? 'This window isn\'t sending' : nodeSummary}</small></span>
              </button>}
              {canPreview && <button className={'live-toggle' + (liveOn ? ' on' : '')} onClick={toggleLive} aria-pressed={liveOn} title="A small live view of the stage in the corner">{liveOn ? <Eye size={14} /> : <EyeOff size={14} />}Live view</button>}
              <button className={'blind-btn' + (blind ? ' on' : '')} onClick={() => { setBlind(!blind); notify(blind ? 'Blind off — the stage shows the lights again (blind changes not recorded are gone)' : 'Blind on — change and record anything; the lights stay as they are'); }} aria-pressed={blind} title="Blind — edit and record without the lights changing"><EyeOff size={15} /><span>Blind</span></button>
              <button className={'keys-btn' + (showKeys ? ' on' : '')} onClick={toggleKeys} aria-pressed={showKeys} title={showKeys ? 'Hide keyboard shortcuts on buttons' : 'Show keyboard shortcuts on buttons'}><Keyboard size={15} /><span>Shortcuts</span></button>
              <button className={'theme-btn' + (contrast ? ' on' : '')} onClick={() => setContrast(!contrast)} aria-pressed={contrast} aria-label={contrast ? 'Turn high contrast off' : 'Turn high contrast on'} title={contrast ? 'High contrast: on' : 'High contrast — grey and thin text becomes white and bolder'}><Contrast size={15} /></button>
              {/* Dark only: no light / dark switch. */}
              <button className="palette-btn" onClick={() => setPalette(true)} title="Search everything (⌘K)"><Command size={14} />K</button>
            </div>
          </header>
          {blind && <div className="blind-banner" role="status"><EyeOff size={14} /><b>BLIND</b><span>You&rsquo;re editing without the lights changing. Record (Q / ⇧Q / R) saves what you see here; GO still runs the real lights.</span><button onClick={() => { setBlind(false); notify('Blind off'); }}>Leave blind</button></div>}
          {bottleAlert && <div className={'bottle-alert ' + bottleAlert.phase} role="alert">
            <b>{bottleAlert.phase === 'standby' ? 'BOTTLE SHOW · STANDBY' : bottleAlert.phase === 'ended' ? 'BOTTLE SHOW · FINISHED' : 'BOTTLE SHOW · ON'}</b>
            <span>{bottleAlert.title}{bottleAlert.where ? ` · ${bottleAlert.where}` : ''}{bottleAlert.client ? ` · ${bottleAlert.client}` : ''} — {bottleAlert.phase === 'standby' ? 'the club is fading down; the lights go to off on GO' : bottleAlert.phase === 'ended' ? 'lights at black; back to you within 30 seconds' : bottleAlert.phase === 'go' ? 'lights fading to off' : <BottleLeft endsAt={bottleAlert.endsAt} />}</span>
            <button onClick={() => setView('bottle')}>Open</button>
          </div>}
          {showKeys && <div className="key-strip" aria-label="Keyboard shortcuts on this screen">
            {[...(onScreen[view] || []), ...everywhere].map(([k, what]) => <span key={k + what}><kbd>{k}</kbd>{what}</span>)}
          </div>}
          {demo && <div className="control-banner demo-banner" role="status">
            <span><strong>Kinelight demo</strong> — the Control page on the festival stage{demoDaysLeft != null ? ` · ${demoDaysLeft} day${demoDaysLeft === 1 ? '' : 's'} left` : ''}. Nothing is sent to the lights.</span>
            <span className="banner-actions">
              {show.fixtures.length === 0 && <button className="ghost" onClick={() => { setShow(() => demoShow()); setProg(() => ({ levels: {}, vdim: {} })); notify('Festival stage loaded'); }}>Load the festival stage</button>}
              <button onClick={() => licence?.open('/pricing')}>See the plans</button>
            </span>
          </div>}
          {editMac && <div className="control-banner" role="status"><span><strong>Backup Mac</strong> — edit only: this Mac doesn’t send to the lights. Run the show from your main Mac, or make this one the main in Settings → Account.</span><button onClick={() => setView('settings')}>Account</button></div>}
          {noLayout.length > 0 && !fixLater && <div className="control-banner" role="status"><span><strong>{noLayout.length} light{noLayout.length === 1 ? ' has' : 's have'} no channel layout</strong> ({[...new Set(noLayout.map((f) => f.model))].slice(0, 4).join(', ')}) — Kinelight can’t find their dimmer, so faders, the grand master and blackout can’t control them.</span><span className="banner-btns"><button onClick={() => setFixOpen(true)}>Fix them</button><button className="ghost" onClick={() => setFixLater(true)}>Later</button></span></div>}
          {fixOpen && <FixLayouts onClose={() => setFixOpen(false)} />}
          {looksOpen && <LooksPicker startNaming={looksOpen === 'record'} onClose={() => setLooksOpen(false)} />}
          {!screenMode && <Look3dMaker />}
          {downGroups.length > 0 && <div className="control-banner" role="status"><span><strong>{downGroups.map((g) => g.name).join(', ').replace(/, ([^,]*)$/, ' and $1')} {downGroups.length > 1 ? 'faders are' : 'fader is'} at 0</strong> — {downGroups.length > 1 ? 'their' : 'its'} lights can’t come on, whatever you do (blackout included). If an APC fader did it, it now has to come up to the on-screen fader before it takes over.</span><span className="banner-btns"><button onClick={() => setShowState((s) => ({ ...s, groups: s.groups.map((g) => (downGroups.some((d) => d.id === g.id) ? { ...g, master: 1 } : g)) }))}>Bring {downGroups.length > 1 ? 'them' : 'it'} to full</button><button className="ghost" onClick={() => setDownOk(downKey)}>Leave down</button></span></div>}
          {outputBlocked && <div className="control-banner" role="status"><span><strong>Another Kinelight window is sending to the lights.</strong> Two windows sending at once makes the lights flash, so this one is just watching.</span><button onClick={() => engine.takeControl()}>Send from this window</button></div>}
          <div className={'content' + (fullBleed ? ' full-bleed' : '') + (preview ? ' with-preview' : '')}>
            {!ready ? <div className="loading">Loading show…</div> : <>
              {view === 'start' && (demo ? <ControlPage /> : <GetStarted />)}
              {view === 'control' && <ControlPage />}
              {view === 'stage' && <Locked feature="core" name="Stage"><StagePage /></Locked>}
              {view === 'patch' && <Locked feature="core" name="Fixtures"><PatchPage /></Locked>}
              {view === 'inuse' && <Locked feature="core" name="Fixtures in use"><FixturesInUsePage /></Locked>}
              {view === 'library' && <Locked feature="core" name="The library"><LibraryPage /></Locked>}
              {view === 'groups' && <Locked feature="core" name="Groups"><GroupsPage /></Locked>}
              {view === 'looks' && <Locked feature="core" name="Looks"><LooksPage /></Locked>}
              {view === 'midi' && <MidiPage />}
              {view === 'mixer' && <MixerPage />}
              {view === 'sfx' && <Locked feature="pyro"><SfxPage /></Locked>}
              {view === 'house' && <Locked feature="core"><HousePage /></Locked>}
              {view === 'bottle' && <Locked feature="core" name="Bottle shows"><BottleShowsPage /></Locked>}
              {view === 'disk' && <Locked feature="core"><DiskPage /></Locked>}
              {view === 'media' && <Locked feature="core"><MediaPage /></Locked>}
              {view === 'videomap' && <VideoMapPage />}
              {view === 'busk' && <Locked feature="busk"><BuskPage /></Locked>}
              {view === 'cues' && <Locked feature="timecode"><CuesPage /></Locked>}
              {view === 'cuelist' && <CueListPage />}
              {view === 'tracking' && <Locked feature="tracking"><TrackingPage /></Locked>}
              {view === 'network' && <Locked feature="core" name="Light output"><NetworkPage /></Locked>}
              {view === 'monitor' && <Locked feature="network"><NetworkMonitor /></Locked>}
              {view === 'settings' && <Locked feature="core" name="Settings"><SettingsPage /></Locked>}
              {view === 'account' && <AccountPage />}
            </>}
          </div>
        </section>
        {preview && <LivePreview />}
        {patchFor && <PatchDialog profile={patchFor.profile} preset={patchFor.preset} onClose={() => setPatchFor(null)} />}
        {builder && <ProfileBuilder initial={builder.profile} onClose={() => setBuilder(null)} />}
        {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
        {menu && <ContextMenu at={menu} onClose={() => setMenu(null)} />}
        {fixtureWin != null && <FixtureWindow id={fixtureWin} onClose={() => setFixtureWin(null)} />}
        {palette && <CommandPalette onClose={() => setPalette(false)} pages={nav.map(([k, l]) => [k, l])} />}
        {recPop && <RecordCuePop key={recPop.id} number={recPop.number} fade={recPop.fade} onClose={() => setRecPop(null)}
          onSave={({ name, fade, fadeOut }) => {
            // A fade out different from the fade in makes it a split fade; the same (or empty) keeps one fade.
            setShowState((s) => ({ ...s, cues: (s.cues || []).map((c) => (c.id === recPop.id ? { ...c, name, fade, fadeDown: fadeOut != null && fadeOut !== fade ? fadeOut : undefined } : c)) }));
            if (player.recording) { player.setRecording(false); notify('Cue saved — record is off'); }
          }} />}
        {toast && <div className="toast" role="status"><span className="pulse" />{toast}</div>}
        {timerPop && (() => { const endAt = roRun?.lxId === timerPop.lxId ? roRun.at + roRun.len * 1000 : timerPop.endAt; return <TimerPop label={timerPop.label} endAt={endAt} pausedAt={paused ? paused.at : null} mini={!!timerPop.mini} onMini={(m) => setTimerPop((t) => (t ? { ...t, mini: m } : t))} onClose={() => setTimerPop(null)} onSkip={() => seekShowRef.current(endAt - 150)} />; })()}
        {popGo && !popGo.timer && <div className="pop-go" role="alertdialog" aria-label="Waiting for GO"><div className="pop-go-box"><small>{popGo.why ? `${popGo.why} · ` : ''}STANDING BY · WAITING FOR GO</small><strong><span className="pop-go-q">Q{popGo.n}</span>{popGo.label}</strong><p>Press <kbd>Space</kbd> or GO to carry on</p><div className="pop-go-btns"><button className="pop-go-go" onClick={() => goRef.current()}>GO</button><button className="pop-go-close" onClick={() => setPopGo(null)}>Not yet</button></div></div></div>}
        <SignInGate />
      </main>
    </LumenContext.Provider>
  );
}

/** Time left in the bottle show that's on, ticking. */
function BottleLeft({ endsAt }: { endsAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  return <>{endsAt ? `${bottleMmss(Math.max(0, (endsAt - now) / 1000))} left — the lights are the bottle show’s until it ends` : 'playing'}</>;
}

/**
 * The timer's window: pops up as soon as a timer starts and counts down (holding still while the show is paused).
 * × tucks it away into a little picture-in-picture in the bottom right (click it to bring it back); Skip to end jumps
 * the whole show to the timer's end. At zero it says "Timer finished" and shows Close.
 */
function TimerPop({ label, endAt, pausedAt, mini, onMini, onClose, onSkip }: { label: string; endAt: number; pausedAt: number | null; mini: boolean; onMini: (m: boolean) => void; onClose: () => void; onSkip: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t); }, []);
  const left = Math.max(0, (endAt - (pausedAt ?? now)) / 1000), done = left <= 0;
  const s = Math.ceil(left), txt = s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  // Always in the bottom-right corner, never in the way of the rest of the screen. Click the time to make it smaller
  // or bigger; at zero it says "Timer finished" with Close.
  return <div className={'timer-pip' + (done ? ' done' : '') + (mini ? ' mini' : '')} role="status" aria-live="polite">
    <div className="timer-pip-top"><small>{done ? 'TIMER FINISHED' : pausedAt ? 'TIMER · PAUSED' : 'TIMER'}</small>{done && <button className="timer-pip-x" onClick={onClose} aria-label="Close">×</button>}</div>
    <b onClick={() => onMini(!mini)} title={mini ? 'Make it bigger' : 'Make it smaller'}>{txt}</b>
    {!mini && <em>{label}</em>}
    {!mini && !done && <span className="timer-pip-sub">Ends {new Date(endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>}
    {!mini && <div className="timer-pip-btns">{done ? <button onClick={onClose}>Close</button> : <button onClick={onSkip} title="Jump the show to the end of the timer">Skip to end ⏭</button>}</div>}
  </div>;
}
