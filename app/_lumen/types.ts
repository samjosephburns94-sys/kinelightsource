export type Role =
  | 'intensity' | 'intensityFine'
  | 'red' | 'green' | 'blue' | 'white' | 'amber' | 'uv' | 'lime' | 'cyan' | 'magenta' | 'yellow' | 'cto'
  | 'pan' | 'panFine' | 'tilt' | 'tiltFine' | 'speed'
  | 'strobe' | 'zoom' | 'focus' | 'iris' | 'frost' | 'prism' | 'gobo' | 'goboRotation' | 'colorWheel'
  | 'spin' | 'blade' | 'bladeAngle' | 'control' | 'fine' | 'generic';

/** A labelled DMX range on a channel: a wheel slot, rotation, prism or shutter mode. */
export type ChanRange = {
  d: [number, number]; t: 'slot' | 'open' | 'closed' | 'rotate' | 'index' | 'shake' | 'prism' | 'strobe' | 'other'; l: string; c?: string; /** OFL gobo picture */ g?: string;
  /** Speed at the start and end of the range: rotation −1…1 (+ clockwise, − anticlockwise, 0 stop; 1 = fastest); shake 0…1. */
  s?: [number, number];
  /** Index (fixed angle) ranges: the angle in degrees at the start and end. */
  a?: [number, number];
  /** Which slot on the wheel (slots, shakes, a slot's rotation). */
  n?: number;
};
export type ProfileMode = { name: string; shortName: string; channels: number; channelNames?: string[]; homeValues?: number[] };
export type Profile = {
  manufacturer: string; manufacturerKey: string; fixtureKey: string; name: string; shortName: string;
  categories: string[]; modes: ProfileMode[]; channels: string[]; source?: string;
  roles?: Record<string, Role>; ranges?: Record<string, ChanRange[]>; physical?: { panMax?: number; tiltMax?: number; beam?: [number, number]; weight?: number };
};

export type FixtureKind = 'mover' | 'wash' | 'par' | 'bar' | 'strobe' | 'dimmer' | 'sfx' | 'other';
export type Vec3 = { x: number; y: number; z: number };

export type Fixture = {
  id: number; fid: number; name: string; model: string; manufacturer: string; mode: string;
  universe: number; address: number; channels: number; channelNames: string[]; homeValues?: number[]; roles?: Role[];
  /** Home values chosen by hand on Fixtures in use (channel index → 0–255). They stay when the standard home is worked out again. */
  homeSet?: Record<number, number>;
  /** Version of the standard home the home values were made with (see HOME_V). */
  homeV?: number;
  color: string; kind: FixtureKind;
  position?: Vec3 | null; trussId?: string | null; hang?: 'down' | 'up';
  yaw?: number; aim?: Vec3 | null;
  /**
   * How the fixture is turned where it's rigged, in degrees, on top of `yaw` (the turn about the vertical, Y): `rotX`
   * tips it forward / back (about the across-stage axis), `rotZ` leans it to one side (about the up-/downstage axis).
   * A light rigged on a raked truss, a side ladder or a wall. Aiming and the 3D view both take it into account.
   */
  rotX?: number; rotZ?: number;
  panRange?: number; tiltRange?: number; invertPan?: boolean; invertTilt?: boolean;
  /** Corrections on what's sent, per channel (by index): flip it, keep it between limits, nudge it. Pan and tilt use invertPan / invertTilt. */
  out?: Record<number, ChanOut>;
  /**
   * Parked channels (by index → the value, 0–255). A parked channel always sends this value — whatever the cues, the
   * programmer, effects, the masters or blackout say — until it's unparked. Set on Fixtures in use.
   */
  park?: Record<number, number>;
  /** Weight (kg) from the library, and how quick its pan / tilt motors are (set by hand; otherwise from size). */
  weight?: number; motorSpeed?: 'fast' | 'medium' | 'slow';
  beam?: [number, number];
  group?: string;
  /** Set on fixtures migrated from Lumen 1 so their channel list is re-read from the new library. */
  refresh?: boolean;
  /** Pyro / SFX settings (only for kind 'sfx'). */
  sfx?: import('./sfx').SfxConfig;
  /** Labelled ranges per channel index (wheels, gobos, prism, shutter), from the library. */
  ranges?: Record<number, ChanRange[]>;
  /** Version of the range labels; older ones are re-read from the library. */
  rangesV?: number;
};

export type Universe = { id: number; name: string; output: number; enabled: boolean };
/** A channel correction (0–255 scale). Applied last, to what goes to the light and to the 3D view. */
/** Video mapping: a light placed on the video takes its colour from that spot (x, y and size are 0..1 of the picture). */
export type VideoMapPoint = { id: number; fixtureId: number; x: number; y: number; size: number };
export type VideoMap = {
  points: VideoMapPoint[];
  /** The Video fader on Control: how much of the video's colour goes over the cues (0..1). */
  amount: number;
  /** Smoothing 0..1 (stops flicker from fast cuts), colour boost 0..1, and below this level (0..1) the light gets no colour from the video. */
  smooth?: number; boost?: number; black?: number;
  /** Also follow the video's brightness (a dark frame dims the light). */
  brightness?: boolean;
};
export type ChanOut = { flip?: boolean; min?: number; max?: number; nudge?: number };
export type Group = { id: number; name: string; color: string; fixtureIds: number[]; master: number };
export type Look = {
  id: number; showId: number; name: string; color: string; fade: number;
  /** It has a stage photo (kept with the show's media as `lookphoto-<id>`). */
  photo?: boolean;
  levels?: Record<number, number[]>; vdim?: Record<number, number>;
  /**
   * A stage look sets every light; a group look only the lights it was recorded with, and follows its groups:
   * `groupIds` are the groups it covered completely (lights added to them later pick the look up too),
   * `partialGroupIds` the groups it only took some lights from (shown faded, not followed).
   */
  scope?: 'stage' | 'groups'; groupIds?: number[]; partialGroupIds?: number[];
  /** Focus points of fixed fixtures and running effects, captured with the look. */
  aims?: Record<number, Vec3>; effects?: Effect[]; refs?: PaletteRefs;
  // legacy fields from Lumen 1 looks
  position?: string; intensity?: number; fixtureIds: number[];
};
export type PaletteKind = 'color' | 'position' | 'beam';
/** A saved colour, position or beam state. Looks and cues that used it follow it when it is updated. */
export type Palette = {
  id: number; name: string; kind: PaletteKind;
  rgb?: [number, number, number];
  /** Per-fixture pan/tilt (0..1) for movers recorded into the palette. */
  pantilt?: Record<number, [number, number]>;
  /** Floor spot used for movers that weren't in the palette when it was recorded. */
  target?: Vec3 | null;
  /** Focus points of fixed fixtures. */
  aims?: Record<number, Vec3>;
  zoom?: number | null; strobe?: number | null;
};
export type PaletteRefs = Record<number, Partial<Record<PaletteKind, number>>>;
export type Cue = {
  id: number; showId: number; number: number; name: string;
  /** Seconds. `fade` is the up time (and the down time unless `fadeDown` is set); `delay` holds the up part back, `delayOut` the down part. */ fade: number; delay: number; fadeDown?: number; delayOut?: number; /** The fade times it had before it was set to Snap, so Fade puts them back. */ fadeMem?: { fade: number; fadeDown?: number };
  /** A note for the cue — what to fix, who it's for, a reminder in rehearsal. */
  note?: string;
  /** Split timing: seconds for colour, position and beam on their own (empty = they follow the fade). */
  times?: { color?: number; position?: number; beam?: number };
  /** Seconds from the first light to the last (left to right on stage), so lights come in one after another. */
  spread?: number;
  /** Move in black: leave this cue's dark moving lights where they are (don't set them up for the next cue). */
  noMib?: boolean;
  /** Seconds after this cue finishes before the next one runs by itself; null = wait for GO. */
  follow: number | null;
  /** Pop-up: when this cue's fade is done (and nothing follows on), a pop-up says what's next and that it's waiting for GO. */
  popNext?: boolean;
  /** Follow counted from when this cue starts (not from when its fade finishes). */
  followStart?: boolean;
  /** The song (track) this cue belongs to; cues without one are listed first. */
  trackId?: number | null;
  /** The look saved alongside this cue when it was recorded (kept in step when the cue is updated). */
  lookId?: number;
  levels: Record<number, number[]>; vdim?: Record<number, number>; aims?: Record<number, Vec3>; effects?: Effect[]; refs?: PaletteRefs; fixtureIds: number[];
  /** Earlier versions, newest last: saved each time the cue is updated, so a bad edit can be put back. */
  history?: CueVersion[];
};
/** A cue's lights as they were before an update. */
export type CueVersion = { at: number; levels: Record<number, number[]>; vdim?: Record<number, number>; aims?: Record<number, Vec3>; effects?: Effect[]; refs?: PaletteRefs; fixtureIds: number[] };
/** A bar. `angle` turns it on the plan, in degrees (positive = anticlockwise as seen on the plan). */
export type Truss = { id: string; name: string; x: number; z: number; y: number; length: number; angle?: number };
/** A drape drawn on the plan as a line of points (metres). */
/** A follow spot: moving heads that stay on a tracked person (or everyone's centre). */
export type FollowSpot = { id: number; name: string; fixtureIds: number[]; mode: 'auto' | 'person' | 'centre' | 'group'; personId?: number | null; /** For mode 'group': a tracked group (a box drawn round people on the Tracking screen). */ groupId?: number | null; /** Group mode with several lights: share them out across the group's people instead of all on its middle. */ spread?: boolean; enabled: boolean; /** Which part of the body to light (default the chest). */ part?: import('./tracking').BodyPart };
/** Camera tracking: the four stage corners as seen on the camera (0..1) and where they are on stage (metres). */
export type TrackingSetup = { img: [number, number][] | null; stage: [number, number][]; spots: FollowSpot[]; aimHeight: number; /** Dancers when no piece is loaded (0 = any). */ cast?: number; /** Areas of the camera picture to ignore (the video wall, the audience, a mirror…): polygons, 0..1. */ masks?: [number, number][][]; /** Inverted: the masks are the only areas tracked (the stage), everything outside them is ignored. */ maskInvert?: boolean; /** Follow lights: 0 = straight onto the dancer, 1 = a slow gentle glide. */ lightSmooth?: number; /** How much the follow lights follow (0 = stay where programmed, 1 = fully on the dancer). */ lightAmount?: number; /** Follow lights aim this many seconds ahead of a moving dancer (covers the motors' lag). */ lightLead?: number; /** The calibration corners were typed in (tape marks), so they don't follow the stage's size. */ stageCustom?: boolean; };
export type VideoWall = { width: number; height: number; bottom: number; trussId: string | null; x: number; z: number; /** What the wall shows: the piece's video, built-in visuals (in the 3D view, when no video plays) or nothing. */ mode?: 'video' | 'visuals' | 'black'; /** 0..1 */ brightness?: number };
export type Curtain = { id: string; name: string; points: { x: number; z: number }[]; height: number; color: string };
export type Show = { id: number; name: string };

export type EffectCategory = 'dimmer' | 'color' | 'position';
export type EffectType =
  | 'pulse' | 'chase' | 'strobe' | 'ramp' | 'flicker' | 'bounce' | 'randomStep' | 'build'
  | 'rainbow' | 'twoColor' | 'colorChase' | 'colorFlicker'
  | 'circle' | 'figure8' | 'panSweep' | 'tiltSweep' | 'ballyhoo'
  /** Any attribute moved by a wave shape (see `attr` and `shape`). */
  | 'wave';
/** What a wave effect moves. */
export type WaveAttr = 'intensity' | 'pan' | 'tilt' | 'zoom' | 'focus' | 'iris' | 'frost' | 'goboRotation' | 'channel';
/** The shape of a wave effect over one cycle. */
export type WaveShape = 'sine' | 'pulse' | 'square' | 'saw' | 'triangle' | 'random';
export type Effect = {
  id: number; type: EffectType; fixtureIds: number[];
  /** Cycles per second when not synced to the tempo. */
  speed: number;
  /** 0..1 depth of the effect. */
  size: number;
  /** 0..1 how far the phase is spread across the fixtures (0 = all together, 1 = one full cycle across them). */
  spread: number;
  /** Fixtures move together in blocks of this many (1 = each on its own). */
  blocks?: number;
  /** Mirror the spread into this many wings (1 = straight across). */
  wings?: number;
  /** When set, one cycle lasts this many beats of the show tempo. */
  beats?: number | null;
  direction?: 1 | -1;
  colors?: [string, string];
  /** How the phase travels across the lights (default: straight across, honouring wings). */
  pattern?: SpreadPattern;
  /** Shuffle for the random pattern / random step. */
  seed?: number;
  /** Wave effects: the attribute moved and the shape. */
  attr?: WaveAttr;
  shape?: WaveShape;
  /** Your own effect (attr 'channel'): the channel it moves, by name, and the DMX values it swings between. */
  channel?: string; between?: [number, number];
  /** Busk: kept in the list but not running. */
  off?: boolean;
};
export type SpreadPattern = 'linear' | 'centre' | 'edges' | 'oddEven' | 'random';
/** Busking runs four effect layers side by side. */
export type BuskLayer = 'pulse' | 'chase' | 'colour' | 'pan';
/** Busk master faders: fx amount, size / spread (0..2, 1 = as set), speed (0.25..4), busk dimmer, and a level per layer. */
export type BuskMasters = { fx: number; size: number; spread: number; speed: number; dim: number; layers: Record<BuskLayer, { level: number; on: boolean }> };
export type Tempo = { bpm: number; anchor: number };
/** What a playing track's music is doing at the playhead (worked out by the player every frame; never saved). */
export type TrackMusic = {
  /** The BPM of the tempo section the playhead is in; null where the track has no BPM (no music, no steady beat). */
  bpm: number | null;
  /** The track's own beat count at `at` (the computer's clock, ms), moving at `live` BPM. */
  count: number; live: number; at: number;
};

export type TimelineKind = 'cue' | 'look' | 'blackout' | 'pyro' | 'fxStop' | 'follow' | 'house' | 'videoMap' | 'videoWall' | 'midi' | 'spotify' | 'sound';
/** Something that happens at a time in a track. */
export type TimelineEvent = { id: number; time: number; kind: TimelineKind; /** Pyro lane: a whole group of devices instead of one (`ref`). */ group?: number; /** Special effects (smoke, haze, fans): the level to run at, 0..1 (default full). Video map / Video wall lanes: the level to fade to. */ level?: number; ref?: number; on?: boolean; duration?: number; /** Blackout / stop effects: seconds to fade in at the start and back out at the end. */ fadeIn?: number; fadeOut?: number; /** The fade times before Snap, so Fade puts them back. */ fadeMem?: { fadeIn: number; fadeOut: number }; /** Stop effects: how much of the effects it stops, 0..1 (default all). */ amount?: number; /** Effects lane: what it does to the running effects (default stop). */ fxAction?: 'stop' | 'pause' | 'slow' | 'fast'; /** Pyro & SFX: the channels to fire on each device (device id → channel index → value 0–255 and seconds). Missing = every timeline channel of the device. */ fire?: Record<number, Record<number, { value: number; dur?: number }>>; /** House lane: the house preset to go to, and its fade (seconds; missing = the preset's own). */ preset?: number; fade?: number; /** Spotify lane: what Spotify does (as a running-order Spotify step). */ spotify?: NonNullable<LxChange['spotify']>; /** 'follow': which lights follow whom from here on (a snapshot of the follow spots). */ spots?: FollowSpot[];
  /** MIDI lane (recorded with REC from a MIDI controller, Stream Deck or the APC): the control it does again, its name,
   *  and either the move of a fader / dial (`pts`: seconds from the event's start → level 0..1) or a button held for
   *  the event's `duration` (`press`). */ midi?: { target: unknown; name: string; pts?: [number, number][]; press?: boolean } };
export type MediaRef = { mediaId: string; name: string; duration: number; type: string };
export type LibraryMedia = MediaRef & { addedAt: string };
export type Track = {
  id: number; name: string;
  audio?: MediaRef | null; video?: MediaRef | null;
  /** Video effects for this piece's video, in place of the video file's own (missing = the file's). */
  videoFx?: FxLayer[];
  /** A recording of the piece being performed, used to rehearse camera tracking in time with the track. */
  rehearsal?: MediaRef | null;
  /** How many dancers are in this piece (numbers 1…cast when tracking). */
  cast?: number;
  /** The rehearsal video, analysed: where everyone is, frame by frame (stored like a video), and the formations. */
  /** Timeline lanes switched off: their events don't play (e.g. run the cues without the tracking). */
  lanesOff?: TimelineKind[];
  /** Marks dropped on the timeline with M while listening, each with a note ("lift here", "spot late"). Nothing plays from them. */
  marks?: { id: number; time: number; text: string }[];
  analysis?: { mediaId: string; fps: number; duration: number; madeAt: string; dancers: number; formations: { from: number; to: number; label: string }[]; passes?: number } | null;
  /** Seconds the video starts after the audio (negative = before). */
  videoOffset?: number;
  /** Trim (Media › Trim): the part of the track that plays, in seconds of the file. The timeline keeps the file's own times. */
  trimStart?: number;
  trimEnd?: number;
  bpm?: number | null; beatOffset?: number; useTempo?: boolean;
  fps: 24 | 25 | 30; duration: number;
  peaks?: number[];
  events: TimelineEvent[];
  /** Timeline: cues that overlap are spread over extra rows in the Cues lane instead of on top of each other. */
  cueStack?: boolean;
  /** Start the track when the song's first cue is run with GO. */
  autoplay?: boolean;
  /** Follow: when the track ends, wait this many seconds, then the next step or cue goes by itself (empty = waits for GO). */
  autoNext?: number | null;
  /** The follow is counted from when the piece starts, not from when its track ends. */
  autoNextStart?: boolean;
  autoNextMem?: number;
  /** Pop-up: when the track ends, the next piece is loaded and a pop-up says what's next and that it's waiting for GO. */
  popNext?: boolean;
  /** A set time of day for this piece ("19:30"): the show clock plans it for then, and at that time a pop-up says it's time. */
  at?: string;
};
/** An act holds songs in running order. A song is a track: its cues, and optionally its audio/video and timeline. */
export type Act = { id: number; name: string; tracks: Track[] };
/** A show: acts → songs → cues. (`tracks` is only on shows saved before acts existed.) */
/**
 * A step in the running order (house lights, audio, video). It sits in the gap before an act (`after` null: pre-show
 * before the first act, the interval before the others), after a piece, or in the post-show (`actId` POST_SHOW), and goes to a house preset — by hand, or by itself with the next piece's first cue (`auto`).
 */
export type LxChange = {
  id: number; actId: number; after: number | null; kind: 'house' | 'audio' | 'video' | 'wait' | 'break' | 'timer' | 'spotify' | 'fade' | 'mixer';
  /** Video step: effects for its video, in place of the video file's own (missing = the file's). */ videoFx?: FxLayer[];
  /** Mixer: the Sound mixer's faders it fades to, over `secs`. Keys name the feed and what's in it, so they work on any
   *  Mac with the same feeds: "Foyer::show" (Kinelight's sound), "Foyer::com.spotify.client" (an app), "Foyer::master".
   *  Values 0–1. `mutes`: feeds it mutes (true) or unmutes (false). Faders not listed are left as they are. */ mixer?: { levels: Record<string, number>; mutes?: Record<string, boolean>; secs: number };
  /** Fade: which line it fades (`lx:<step id>` or `p:<piece id>`), what (its sound, its picture — the video on the wall and the screen output — both, or the house lights), to what level
   *  (0–100 %), over how long, and whether to stop it at the end (a fade to silence, or to black). */ fadeOf?: { ref?: string; what: 'sound' | 'house' | 'video' | 'both'; to: number; secs: number; stop?: boolean };
  /** Spotify (macOS, through its AppleScript): what to do, which link (playlist / album / track), and the volume and
   *  seconds for fades. */ spotify?: { action: SpotifyAction; uri?: string; volume?: number; seconds?: number; on?: boolean };
  /** Timer: how long it runs (seconds), or until a time of day ("19:25"). It starts as soon as its line runs; when it's
   *  over a "Timer finished" pop-up shows (and its Follow, if on, counts from then). */ timer?: number; timerUntil?: string;
  /** Wait: how many seconds it waits before the next step or cue goes by itself. */ wait?: number;
  /** Follow: the next step or cue goes by itself this many seconds after this one (empty = it waits for GO). */ follow?: number | null;
  /** Audio / video follow: count the follow time from when it finishes, not from when it starts. */ followEnd?: boolean; /** Pop-up: when it finishes (the file ends, the fade is done), a pop-up says what's next and that it's waiting for GO. */ popNext?: boolean; /** A set time of day ("19:30"): the show clock plans it for then, and at that time a pop-up says it's time. */ at?: string; /** The delay it had before follow was turned off (so turning it back on keeps it). */ followMem?: number;
  /** House: the preset and its fade. */ preset: number | null; fade?: number;
  /** House: goes by itself with the next piece's first cue. Audio / video (and house with this off) are their own GO step. */ auto: boolean;
  /** Audio playback / video: the file it plays (a video plays on the video wall). */ media?: MediaRef | null;
  /** Video: the level its picture starts at when the step runs, 0–100 % (not set: the video wall's level is left as it is). */ pictureAt?: number;
  /** Video: when it gets to its end it starts again, until something else takes the screen or it is stopped. */ loop?: boolean;
  /** Audio playback / video, trimmed (Media › Trim): the part of the file that plays, in seconds of the file. */ trimStart?: number; trimEnd?: number;
  note?: string;
};
/** A piece taken out of the running order: kept (with its cues) until it's deleted again from Deleted pieces. */
export type DeletedPiece = { track: Track; actId: number; actName: string; index: number; cues: Cue[]; deletedAt: string };
/** The interval before an act: how long it should be (minutes) and, while it's being timed, when it started (ms since 1970). */
/** One question on the pre-show checklist. */
export type CheckItem = { id: number; text: string; done?: boolean };
/** What a Spotify step does (each is one fixed AppleScript run by the bridge). */
export type SpotifyAction = 'playUri' | 'play' | 'pause' | 'fadeStop' | 'fadeIn' | 'fade' | 'volume' | 'next' | 'previous' | 'shuffle' | 'open';
export type Interval = { mins: number; startedAt?: number | null };
/**
 * A call on the Shows soundboard: a recorded announcement ("This is your ten-minute call…") that can be fired at any
 * moment. Firing it turns down whatever is playing, plays the call, and brings the level back (calls.ts).
 */
export type Call = { id: number; /** What its button says (the file's name if empty). */ name?: string; media: MediaRef };
export type Production = { id: number; name: string; acts: Act[]; tracks?: Track[]; lx?: LxChange[]; deletedPieces?: DeletedPiece[]; /** Interval timers, by the act that comes after the interval. */ intervals?: Record<number, Interval>; /** The pre-show checklist: questions ticked off before the show can run. */ checklist?: CheckItem[];
  /** The soundboard: its calls, in the order their buttons are shown. */ calls?: Call[];
  /** The soundboard's own volume, in dB on top of each call's level (0 if not set). */ callsLevel?: number;
  /** How far everything else is turned down while a call plays: the per cent of its level that is left (25 if not set). */ callsDuck?: number };

export type ShowState = {
  /** Settings › Running order colours: the colour of each kind of step (house, audio, video, wait). */
  roColors?: Partial<Record<'house' | 'audio' | 'video' | 'wait' | 'break' | 'timer' | 'spotify' | 'fade' | 'mixer', string>>;
  /** Spotify playlists saved on Settings › Spotify AppleScript, to pick from in the running order. */
  spotifyPlaylists?: { id: number; name: string; uri: string }[];
  /** Which Spotify app to control ("Spotify", or another copy such as "Spotify Old"). */
  spotifyApp?: string;
  /**
   * How cues record. Normal: a cue saves every light, so playing it always gives the same stage. Tracking: a cue saves
   * only the lights that changed; the others carry on from the cues before it.
   */
  cueMode?: 'normal' | 'tracking';
  videoMap?: VideoMap;
  /** Video effects for each video file (by media id): layers applied in order, live, wherever the video shows. */
  videoFx?: Record<string, FxLayer[]>;
  /** The timeline's rows (lanes), for every piece: their order, and the ones hidden (hidden rows still play). */
  timelineRows?: { order?: TimelineKind[]; hidden?: TimelineKind[] };
  /**
   * Gobo pictures per light type and slot ("maker|model|channel|slot label" → picture): from Update gobos (a
   * "/gobo-pic/…" file kept by the bridge) or uploaded by hand (a small data: picture, never replaced by an update).
   */
  goboPics?: Record<string, string>;
  /** Set once cues, looks and shows have had low "open" shutter values moved to the top open value. */
  shutterV?: number;
  /** Move in black: moving lights that are dark get ready for the next cue they're in (default on). */
  moveInBlack?: boolean;
  /** Seconds a move in black takes. */
  mibFade?: number;
  version: 2;
  fixtures: Fixture[];
  universes: Universe[];
  groups: Group[];
  looks: Look[];
  shows: Show[];
  activeShow: number;
  /** Metres. The apron is an optional extension past the downstage edge, into the audience. */
  stage: { width: number; depth: number; height: number; apronDepth?: number; apronWidth?: number; apronFront?: number; /** An open-air stage: the 3D view draws sky, a field, a roof, PA and a crowd instead of a room. */ outdoor?: boolean };
  trusses: Truss[];
  curtains?: Curtain[];
  /** LED / projection wall. Hangs from a bar (centred on it) or stands at `z`; `bottom` is its height off the deck. Shows the playing piece's video. */
  videoWall?: VideoWall | null;
  tracking?: TrackingSetup;
  customProfiles: Profile[];
  grandMaster: number;
  haze: number;
  /** 0..1 room light in the stage view (0 = dark, only the beams). */
  ambient?: number;
  tempo?: Tempo;
  cues?: Cue[];
  palettes?: Palette[];
  productions?: Production[];
  activeProduction?: number;
  /** House lights: their own channels, zones, presets and master. */
  house?: import('./house').HouseState;
  /** The venue this show's rig belongs to (saved in the show folder under Venues/<name>). */
  venue?: { name: string } | null;
  /**
   * Beat maps from Media › Analyse track, by media file: every beat's time and the stretches that hold one tempo.
   * A piece whose track has one follows it (instead of one BPM laid over the whole track).
   */
  beatMaps?: Record<string, import('./beats').BeatMap>;
  /** Busk presets (Busk › Presets): each one a whole busk set-up — lights, effects and masters. */
  buskPresets?: import('./busk').BuskPreset[];
  /** Busk › Faders: the groups whose master faders are shown there (group ids, in the order they were added). */
  buskFaders?: number[];
  /** Settings › Fades: which extra kinds of channel fade with a cue (the rest jump). */
  fadeKinds?: Partial<Record<import('./fadeKinds').FadeKind, boolean>>;
  /** Media › Normalise, by media file: its measured level, whether it's levelled, and a trim in dB. */
  trackLevels?: Record<string, import('./trackLevel').TrackLevel>;
  /** Names for the colour headings groups sit under, by colour (lower-case hex). */
  colourNames?: Record<string, string>;
  /** One DMX channel held at `value` only while pyro is armed (a master safety / enable for the firing system). */
  pyroSafety?: { on: boolean; universe: number; address: number; value: number };
  /** Media added on the Media tab and not yet given to a piece (kept in the show folder under Media/New). */
  mediaLibrary?: LibraryMedia[];
};

export type Programmer = { levels: Record<number, number[]>; vdim: Record<number, number>; refs?: PaletteRefs };

/** One place DMX goes: a node (or a console / visualiser) and which output universes it gets. */
export type OutputNode = {
  id: string; name: string; protocol: 'artnet' | 'sacn';
  /** unicast: straight to `ip`. broadcast (Art-Net): everything on the network. multicast (sACN): each universe's 239.255.x.x group. */
  send: 'unicast' | 'broadcast' | 'multicast'; ip: string;
  /** Output universe numbers this node gets (ignored when `all`). */
  universes: number[]; all: boolean; enabled: boolean;
  /** sACN priority for this node (1–200, default 100). */
  priority?: number;
};
export type NetworkForm = {
  interfaceIp: string; targetIp: string; fps: number; enabled: boolean; protocol: 'artnet' | 'sacn'; addressFamily: '2' | '10'; subnet: string; port: number; autoTarget: boolean;
  nodes?: OutputNode[];
  /** sACN: priority (1–200) and the name consoles and nodes show for Kinelight. */
  sacnPriority?: number; sourceName?: string;
  /** Art-Net: send ArtSync after each frame so nodes change every universe at once. */
  artSync?: boolean;
  cid?: string;
  /** Phone remote (served by the bridge at :8787/remote): on/off and an optional PIN. */
  remoteEnabled?: boolean; remotePin?: string;
  /** OSC in (UDP): on/off and port. */
  oscEnabled?: boolean; oscPort?: number;
  /** OSC out: where Kinelight tells other software what it just did. */
  oscOutHost?: string; oscOutPort?: number;
  /** Cloud backup: a synced folder on this Mac (Google Drive for desktop, Dropbox, iCloud) to copy backups into. */
  cloudDir?: string; cloudEnabled?: boolean;
};
export type DiscoveredNode = { ip: string; shortName: string; longName: string; outputs: number[]; inputs: number[]; mac: string; bindIndex: number; sacn: boolean; at: number };
export type OtherSource = { protocol: 'artnet' | 'sacn'; ip: string; name: string; universe: number; priority: number | null; at: number };
export type BridgeStatus = { remote?: { osc: { port: number; last: { address: string; args: (number | string)[]; from: string; at: number; used: boolean } | null; lastOut?: { address: string; args: (number | string)[]; at: number } | null }; phoneConnected: boolean }; discovered?: DiscoveredNode[]; others?: OtherSource[]; sacnSources?: { ip: string; name: string; universes: number[]; at: number }[]; nodePings?: Record<string, { reachable: boolean; ms: number | null } | null>; controller?: { id: string; ageMs: number } | null; online: boolean; interfaces: { name: string; address: string; netmask: string }[]; settings: NetworkForm; latency: { reachable: boolean; ms: number | null }; framesSent: number; lastSentAt: string | null; universes: { universe: number; values: number[] }[] };

/** One layer of a video's effects. `amount` 0..1 (Brightness, Contrast and Colour strength: 0.5 = as it is). */
export type FxLayer = { id: number; kind: 'mono' | 'sepia' | 'invert' | 'brightness' | 'contrast' | 'saturate' | 'hue' | 'blur' | 'colour' | 'vignette' | 'mirror'; amount: number; off?: boolean; /** Colour layer: the colour and how it mixes with the picture. */ color?: string; blend?: 'color' | 'multiply' | 'screen' | 'overlay' | 'soft-light' };
