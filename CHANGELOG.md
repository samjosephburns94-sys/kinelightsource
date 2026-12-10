# Changelog

Kinelight for Mac. Downloads are on the [releases page](https://github.com/samjosephburns94-sys/kinelight.app/releases);
subscribers also get them from their Subscriptions page on [kinelight.brnzy.co.uk](https://kinelight.brnzy.co.uk).

## Unreleased

### Bottle shows (new)
- **Bottle shows** on the side bar (under Shows) and in a new **Bottle Shows** menu on the Mac menu bar. It opens with
  a password, set in Bottle shows › Settings.
- **Schedule first.** Today's shows, pre-booked ones and completed ones. A show flashes red 10 minutes before it's due.
  **Create show** sits at the top and the bottom.
- **Create a show.** A bottle show programmed on the Shows page (its song, video, timeline and cues), or a **custom
  show**: the client's name, table or booth, what they're celebrating (or Other, typed in), four interests, their
  favourite colour, a song found on Spotify (the link is kept), a personal message and a time.
- **Standby, GO, Complete.** Standby warns the operator (a banner across Kinelight) and fades the club down. GO fades
  the lights to off, then the show starts. At the end the lights fade to black and go back to the operator, as they
  were, within 30 seconds. Complete moves it to Completed.
- **Live graphics.** Open the bottle screen on the video output: the client's name and message in their colour, and a
  three.js scene for each interest.
- **Phone app for the bottle girls** at `http://<this Mac>:8787/bottle`: sign in, schedule, create, Standby, GO and
  Complete.

## 0.5.0 — 10 December 2026

A sound mixer for FOH, the foyer and anywhere else, a running order you can read at a glance, layered video effects,
new timeline lanes for house lights, Spotify and the piece's own sound, and a simpler, tidier layout everywhere.

### Highlights
- **Sound mixer.** A new Mixer page. Make a feed for each place you send sound (FOH, the foyer, a second room, the
  dressing rooms), each on its own output and channels, with its own master and mute. Every feed has a fader for
  the show's sound, for apps such as Spotify, and for **microphones and line inputs**. Every fader and mute can go on
  MIDI.
- **One row per GO.** In the running order, steps that go together sit side by side under one GO number, each as a
  small coloured card that says what it does in a few words ("To Show", "Down to 30%", "Video out, then stop") and how
  long it takes. Show mode drops every edit control; Edit mode opens a step in a panel down the right.
- **Video effects.** Layer effects on any video — black & white, a colour over the top, contrast, old film, dark
  edges, mirror and more — live on the screen output, the 3D wall, the previews and in the colours the lights take from
  the video. Your file is never changed.
- **New timeline lanes.** House lights, Spotify, Sound (fade the piece's own track or video sound) and MIDI, and
  **Edit rows** to choose which rows every timeline shows, and in what order.
- **Record your MIDI controller.** Press REC, play the piece and move your faders: the moves are recorded onto the
  timeline and play back the same every time.

### New layout
- **Side bar in groups.** Patch (Library, Fixtures in use, Fixtures, Groups), Extras and Network (Output, Network)
  open and close like folders, so the side bar is shorter and everything is still one click away.
- **Settings as sections that open and close:** Appearance, Sound, Video, Phone remote, Default fades, Controllers &
  output and Show. Only the section you open takes up room.
- **Dark only.** The light theme is gone; the high-contrast switch stays.
- **Zoom** (Settings › Appearance) makes the whole app bigger or smaller, for a small laptop or a big screen.
- **Shows page.** The GO panel stays pinned at the top with a **jump bar** under it — Now, Pre-show, each act and its
  pieces, Interval, Post-show — so you can get anywhere in a long show in one click. The add buttons have short names
  (Piece, House lights, Audio playback, Video, Break, Wait, Timer, Spotify, Fade, Mixer, Act), and the rarely used
  tools (cue sheet, renumber, download, open a show file, delete all) are under **More**.
- **Running order, Show mode:** one row per GO; rows you've done fade back; the live row shows NOW and the next shows
  NEXT; each row has Play from here. Pieces show their name, cues, length and how they start, with no edit controls.
- **Running order, Edit mode:** click a card to change it in the panel on the right — when it starts (**With GO**,
  **After a wait**, **When it ends** or **Own GO**) and everything else about it. **+ with GO** adds a step that goes at
  the same moment as the others in that row. Esc closes the panel.
- **MIDI page:** choosing what a control does is now step by step — a section, then a kind of control, then which one
  — as buttons on screen instead of long lists. Only the main MIDI device is listed when one is connected; Stream Deck
  folds away when it isn't plugged in, and OSC when it's off.
- **Looks** open full size.

### New
#### Sound
- **Sound mixer** (Mixer, in the side bar; Settings › Sound has a shortcut).
  - **Start with FOH** makes the main feed: where Kinelight's sound already plays. Its master is your Sound output
    level and its mute is your Sound output mute, so nothing changes until you add more.
  - **Add a feed** for each other place, on any output and channel pair. Other feeds get their own copy of the show's
    sound, which follows fades and soundboard ducking.
  - **Add an app** (Spotify first): its sound comes through Kinelight wherever its fader is up, and goes quiet on its
    own speakers while it does. With every one of its faders down, it plays as normal.
  - **Add an input**: any microphone or input on the Mac — one channel, or a stereo pair — with a name and up to
    +24 dB of gain. Raise its fader in a feed and it plays there.
  - **M** under any app or input mutes it in every feed at once, with no gap in the rest of the sound.
  - Levels move live, with meters on every strip.
- **Mixer step** in the running order: set any mixer faders to new levels over a fade time — the foyer down when the
  show starts, up again at the interval.
- **MIDI for the mixer:** a fader for any source in any feed, a feed's master, **output mute** (a whole feed) and
  **input / app mute** (a mic or an app, everywhere).

#### Timeline
- **House lights lane.** Pick a house preset and add it at the playhead (or right-click the lane). Click it for its
  own fade. Jumping into a piece puts the house where the lane has left it by then.
- **Spotify lane.** Anything a Spotify step can do — play a playlist, fade in, fade to a volume, fade out and stop,
  pause, resume, set the volume, next — at a moment in a piece. Click it to choose the playlist, volume and fade.
  Jumping around the timeline never starts Spotify.
- **Sound lane.** Fade the piece's own sound — its track, or its video's sound — to a level over a time: under a
  speech, out at the end. Drag its end to give it a length and the sound comes back up after. Jumping into a piece
  puts the sound at the level the lane has by then.
- **MIDI lane.** With REC on, moves on your MIDI controller are recorded onto the timeline as you play, and replay
  with the piece. Record again over part of it to punch in; click a recording to see and edit its curve.
- **Edit rows.** Where the timeline said Track, **Edit rows** lists every row: untick to hide one, drag (or the
  arrows) to reorder. It applies to every piece's timeline, in Shows and on Control, and is saved with the show.
  **Back to the usual order** puts it back. A hidden row still plays; its power button is what stops it.

#### Video
- **Video effects** (Media › open a video › Effects). Add layers and they work top to bottom, each on the picture the
  ones above it made:
  - Black & white, Colour over the top (Tint, Multiply, Glow, Overlay or Soft light), Contrast, Brightness, Colour
    strength, Shift colours, Old film, Negative, Soft focus, Dark edges and Mirror.
  - Each layer can be turned off, set with its slider (double-click puts it back), dragged into another order or
    removed. Starting points: Black & white, B&W + colour, Old film, Cold night and Warm glow.
  - On a piece's video, or a running-order video, choose **Same as the file** (the same everywhere that file is used)
    or **Just for this piece**.
  - The effects show live on the screen output, the 3D wall, every preview and in the colours the lights take from the
    video (Video mapping).

#### MIDI and controllers
- **Take over lights by their real channels.** The take-over editor works per type of light, with the channels that
  light really has, its ranges by name, saved palettes and framing.
- **Move pads and keys.** Choose **Move** at the top, then drag a pad on your controller's picture (or a Stream Deck
  key) to where you want it.
- **A look on a fader**, and **take over lights** from a fader or pad.

#### Looks
- Each look's picture is a **3D view of the stage, always from the front.**
- **Delete several looks at once.**

### Changed
- **Steps that go together share a row.** A step that follows from when the one before starts now sits next to it
  instead of underneath, in both modes.
- **Loading a piece** puts dark lights straight onto its first cue's colour, position and beam (move in black), so the
  first GO fades up with nothing moving or changing colour.
- **The end of a piece:** effects stop where they are and the lights fade out as they are — no more blinking or dimmed
  lights coming up. After the music ends, the lights hold for 5 s before the end blackout and the follow.
- The feed mute on MIDI is now called **output mute**, and the mixer's fader on MIDI lists inputs too.

### Fixed
- The Shows page scrolls again, so every piece in a long show is reachable for reordering, with the GO panel and jump
  bar still pinned.
- The Shows page's left column always fits its own width and narrows on small windows; its add buttons no longer run
  off the edge.
- The Stream Deck card's text.

### Good to know
- The sound mixer needs the Mac app (not the browser version) and **macOS 14.2 or later**. The first time an app or the
  show is sent through it, macOS asks to let Kinelight record this computer's audio (Screen & System Audio Recording);
  inputs need Microphone access. Allow both.
- An input whose device runs at a different sample rate is switched to the output's rate while it's in a feed.
- Keep a live microphone out of any feed whose speakers it can hear, or it will howl.
- The phone remote's picture doesn't show video effects yet.
- Shows saved in 0.5.0 keep everything older versions understand. New things (video effects, timeline rows, house,
  Spotify and Sound lane events, mixer steps) are added alongside and are simply ignored by an older Kinelight. The
  sound mixer's set-up is kept on each Mac.

## 0.3.0 — 9 November 2026

The biggest update so far: blind and tracking cues, move in black, video mapping, a window for every fixture,
house lights, pyro on the timeline, and right-click menus across the whole app.

### Highlights
- **Video mapping.** A new screen: drag lights onto the video and they take its colour, live. A Video fader on
  Control fades it in over your cues. The screen output and second screens live here now.
- **Blind.** Change lights, fire looks and record cues without the stage changing. GO still runs the real lights.
- **Tracking mode.** Switch a show between Normal (each cue is the whole stage) and Tracking (a cue only holds what
  changed). **Update** (⇧Q) puts your changes back into the live cue, and every cue keeps a **history** you can
  compare and put back.
- **Move in black.** Lights that are out get ready for their next cue while nobody can see them move.
- **Split timing.** Colour, position and beam can each have their own fade, and lights can come in one after another.
- **Fixture window.** Open any light to see every channel, test it, and **flip**, limit or nudge a channel (a zoom
  that goes the wrong way, a dimmer that flickers at the bottom). The 3D view follows.
- **Right-click menus everywhere,** matched to what you click and the page you're on.
- **House lights, Disk, Media and Venues** screens, and **Pyro & SFX on the timeline**, channel by channel.

### Programming
- Highlight dims the selection to 50% and keeps its colour; **‹ ›** (N / ⇧N) step light by light at full.
- **Odd / even / thirds / halves** of the selection in one tap.
- **Fan & mirror** for moving lights: fan pan and tilt, mirror left onto right, line them all up.
- On Control, **hold the right mouse button** on the stage to point the selected lights; left still orbits in 3D.
- Every light gets the same sensible home, and RGB lights with no dimmer get a **virtual dimmer**.
- Colour: search **LEE and Rosco** filters, save your own colours, CTO / CTC beside the colour mix.
- Beam: zoom with its beam angle, focus, iris, frost and **framing shutters**.
- **Create your own effects** on any channel; effects run cell by cell along pixel bars.
- Gobos, prisms, iris, frost and focus show in the visualiser; pan / tilt spin turns the head.

### Cues and playback
- **Stage looks and group looks.** L opens Looks (R records, U updates), group looks only touch their groups.
- Pop-up cues, follows from the start or end of anything, and every delay in a chain adds up.
- Pause holds everything: cues, follows, timers, fades, house lights and the track.
- Skip back and forth across the whole show from the GO panel; the tracker follows.

### Shows and running order
- **Copy, paste and duplicate** shows, acts, pieces and cues — keep a template show and duplicate it.
- Running-order items for **house lights, audio, video, waits, timers, breaks, Spotify and fades**.
- Set a time of day on a row; a show clock and a to-scale show timeline down the right.
- iPad Show view with a full-screen tracker and the house lights.

### Timeline
- House and Pyro & SFX lanes; cue pills as long as their fade; blackout and stop-effects fades.
- Arrow and box tools, copy and paste, and right-click to add, move, retime or delete.

### Screens, files and rig
- **House lights:** zones, presets, House Full and a House master, on the timeline and the running order.
- **Disk:** a show folder on the Mac with saves, autosaves and backups. **Media:** every song and video in the show.
  **Deleted media** keeps what you remove. **Venues** save a stage, its bars and outputs for touring.
- Lights with smoke built in (Chauvet Vesuvio and friends) stay lights, with the smoke as a special effect.
- LED bars with no channel names get a real layout.

### Control surfaces and remote
- **Elgato Stream Deck +** support. Plug it in and press Connect in Settings → Stream deck; after that Kinelight
  finds it by itself (close Elgato's own Stream Deck app first).
  - The 8 keys show what they do and light up when on: GO, Back, Blackout, Tap, Record cue, Clear, Highlight and Stop
    effects to start with.
  - The touch strip shows the loaded piece — waveform, cues and playhead — with each dial's job and level. Tap to jump,
    swipe to move along, hold to follow the playhead.
  - Dial 1 zooms the track (press: follow), dial 2 scrubs (press: play / pause), dial 3 is the grand master (press:
    blackout), dial 4 the sound (press: mute).
  - Every key and dial can be changed to something else.
- The phone remote's **Focus** tab: odd / even, light by light with Highlight, zoom and focus, Update cue.

### Fixed
- The Avolites library imports properly again, so the library has **over 20,000 fixture profiles** with the Open
  Fixture Library — and gobos and spin now show for Avolites lights.
- A house change, fade or Spotify step after the last piece in an act not following on.
- The pop-up not showing for audio and video steps.
- Right-clicking a fire or smoke hold button can't fire it.
- Faster start-up, and more memory for the light bridge.

### Every change in 0.3.0

- **Right-click everywhere, matched to where you are.** Every page now adds its own items to the top of the empty-space menu (e.g. House: house full, presets, add zone; Stage: add truss, draw curtain, video wall, lock rig; Busk: add window, layouts, clear busk), with Undo / Blind / Record cue / Search below. New item menus: GO & live panel (GO, Back, go to cue, stop follows, update / record, reset show clock), Blackout (now / over 3 s / 10 s), Master fader, Smoke & FX holds (run 5 / 10 / 30 s, half level) — and right-clicking a hold no longer starts it — House preset buttons (go now / over 3 / 10 s, record into it, rename), the show bar (marks: play from here, go to cue, move to playhead, delete; bar: play from here, record a cue here, REC, zoom), the timeline (blocks: play from here, go to cue, fade 0–5 s, fade in/out, length, move to playhead, duplicate, copy, delete; several picked: move / shift / delete together; lanes: paste here, record a cue here, add [look / pyro / house…] here, lane on/off; ruler: play from here), running-order steps (run / stop, choose file, house preset, move up / down, duplicate, copy, paste after, delete) and gaps (add house / audio / video / wait / timer / break, paste), palettes, colour swatches (fade / now / every other light / save as palette), gobo & wheel slots (set, shake, DMX table), running effects (stop, faster / slower, move / copy to the selection), the programmer header, Busk windows / empty cells / group tiles / presets, Stage trusses / curtains / floor / not-on-stage lights (also on the 3D/plan view), Fixtures rows (duplicate at the next free address, re-address, delete), Library profiles, Media files and empty slots, Pyro cards (arm / safe only — firing is only ever from the FIRE button, and right-click can't fire), smoke / haze cards, House zones and presets, follow spots and tracking groups, Output nodes, saved show files and monitor rows.

- **Video mapping** (new screen on the left, after Media). The screen output (display, brightness, black, where the video sits) and the second-screen windows have moved here from Settings. **Lights coloured by the video:** drag a light or a group from the list onto the picture (or right-click the picture to place the selected lights or a group); each light takes the colour of the video where it sits, live, as the piece plays. Drag a dot to move it; right-click it for spot size or to remove it. Smoothing, colour boost, black level and "follow brightness too" are on the page. A purple **Video** fader appears on Control (next to Master) once lights are mapped: it fades the video's colours in over the cues — colour only, so the cue still decides how bright each light is. Works on RGB, RGBW and CMY lights (colour-wheel-only lights are left alone).

- **Fixture window.** Open a light (right-click → Open fixture…, Open on its Fixtures row, double-click the row, or click its name in the programmer) to see every channel with what the cue says and what's actually sent, a test fader (put back when you close), and corrections: **Flip** (0 ↔ 255, 16-bit pairs flip together), **Low / High** limits and **Nudge**. Corrections are applied last, so they go to the light *and* the 3D view; cues don't change. Pan / tilt flips are the light's Invert pan / tilt, so aiming still lands where you point. "Same for all" applies a change to every light of that model and mode; corrected lights show a FLIP badge. Position and Details tabs hold pan/tilt range, mounting, name, number and address.

- **Right-click menus everywhere.** Groups (tiles and faders), looks (Control, L pop-up, Looks page), cues (Control cue list and Shows cue table), fixtures (Fixtures page rows; lights on the Stage page), and shows / acts / pieces on the Shows page each have their own menu, the same wherever you right-click them. Anywhere else gets a general menu (Undo, Redo, Blind, Highlight, Record / Update cue, Looks, Search, Shortcuts). Text boxes keep the normal copy / paste menu; on the Control stage the right button still points the lights.

- **Copy, paste and duplicate** on the Shows page. Right-click a show (top strip), an act or a piece (left bar), or a cue (cue table) for Duplicate, Copy and Paste. There's also a Duplicate show card next to New show (good for keeping a template show), and a duplicate button on the show name and each act. Copies are independent: new cues, their own timelines (cue marks point at the copied cues) and running-order steps; copied cues aren't linked to the original's look. Pasting cues after a cue numbers them in between (Q1 → Q1.5); at the end of a piece they carry on from the last number. The clipboard is kept until you copy something else.

- **Move in black** (Cues page, on by default, with its own time). When a cue has finished, any light that's out and comes on in the next cue takes that cue's colour, position and beam while it's dark, so movers don't swing and colours don't change as they fade up. Lights running an effect are left alone; untick "Move in black after this cue" on a cue's Timing to skip it there.
- **Split timing** (Cues page → Timing on each cue). Colour, position and beam can have their own times (intensity keeps the cue's fade), and Spread brings the lights in one after another, left to right across the stage. GO and follows wait for the whole thing.
- **Odd / even / thirds / halves.** A row under the programmer header picks from the selection: Odd, Even, 1/3, 2/3, 3/3, Left half, Right half, Reverse, All. Patterns pressed one after another pick from the lights you started with.
- **Fan & mirror** (Position tab, two or more movers). Fan pan and Fan tilt spread the lights from where they are, end to end or out from the middle; Mirror L → R / R → L copies one side onto the other turned the other way; All the same lines them up.
- **Phone focus remote.** The Focus tab on the phone remote now has Odd / Even / thirds / halves, ‹ › to go light by light with Highlight, Zoom and Focus sliders, and Update cue / Record new cue / Record look.

- **Right-drag to point** (Control, Plan and 3D). Hold the right mouse button on the stage and move: the selected lights follow the mouse across the floor. Left-drag still orbits in 3D; panning the view is now on the middle button (the scroll wheel still zooms).

- **Blind.** A Blind button in the top bar: change lights, fire looks and record cues or looks without the real lights moving. The stage view shows the blind version (with a purple BLIND banner); GO still runs the real lights. Leaving blind throws away anything not recorded.
- **Normal / Tracking mode** (Cues page). Normal: every cue is the whole stage, as before. Tracking: a new cue only keeps the lights you changed, and the rest carry on from the cues before; jumping to a cue gives the same stage as running through to it. The cue stack shows TRACK when it's on.
- **Update.** ⇧Q (or Update in the cue stack) puts what you've changed back into the live cue. In tracking mode only the changes are merged in. In the L pop-up, U then a look updates that look.
- **Cue history.** Every Update keeps the version before (the last 12). The new History button on each cue row lists them with what's different, puts one back, and compares the cue with the one before.
- **Highlight at 50%.** Highlight dims the selected lights to 50% and leaves their colour, gobo and everything else as they are. Stepping with ‹ › (N / ⇧N) puts the one you're on at 100% so you can work on it. Pressing Highlight again puts the levels back (any other changes you made stay, and so does a level you set yourself) and reselects everything you had selected.
- Programmer header: ‹ Highlight › sit in one row, and the intensity buttons wrap instead of running off the panel.
- **Next / previous light.** ‹ and › either side of Highlight (N / ⇧N) step through the lights one at a time, within the selection if several were selected; with Highlight on, the highlight moves with you.

- **Stage looks and group looks.** Recording a look (R in the L pop-up, or Record in the Looks panel) asks for a name and whether to record the **whole stage** or just the **selected groups**. A stage look sets every light. A group look only touches its lights, everything else carries on, and the next cue takes over as usual. Group looks show their groups' colours down the edge (faded where they only took some of a group's lights). They follow their groups: lights added to a group later pick the look up from a light of the same type. The Looks panel and the L pop-up list stage looks first, then group looks (the selected lights' group looks first in the pop-up). Older looks are sorted automatically.
- Fixed: a look recorded with an RGB light at home brought it back on at full instead of out.
- **Fixed: gobos (and spin) not showing for Avolites personalities.** Their catch-all "Raw DMX 0–255" setting matched every value before the real gobo or spin did. It's now dropped (and no longer shows as a button), and the narrowest setting always wins.
- **Gobos, prisms, iris, frost and focus show in the visualiser.** In both the plan and 3D, the spot is cut by the gobo the light is on (the library's picture, or the same drawn pattern as its button), turning with gobo rotation, wobbling with shake, or held at its index angle. A prism splits the beam into one image per facet, round a ring (circular) or along a line (linear), turning with prism rotation, and the 3D view shows a beam in the haze for each facet. Iris shrinks the beam; frost and focus soften the edge. Washes and pars keep a soft edge.
- **LED bars with no channel names get a real layout.** When the library gives a mode as "Channel 1…80", Kinelight reads the mode's name: "RGBWL (16 cell), 80 DMX" becomes Red 1, Green 1, Blue 1, White 1, Lime 1, Red 2… (only when the colours times the cells add up to the channel count). Patched bars are fixed when the show opens, so colour and the virtual dimmer work on them, and the "no channel layout" warning goes.
- **Effects run along pixel bars.** Each cell is its own step, so a chase or a spread runs down every bar's cells and on across the next bar. Pan / tilt and your own channel effects stay per light.
- **Position only shows for lights that move.**
- **L opens Looks** instead of recording one: tap a look or press its number to fire it, R records a new look and closes, L or Esc closes.
- **Pan / tilt spin turns the head in the views.** Plan and 3D both show endless pan and tilt spinning, at the speed and direction its value means.
- **Framing shutters in Beam.** Lights with framing blades (the Ayrton Diablo, and any with "Blade 1A…", "Shutter 1 / Shutter 1 Angle" or "Framing Rotation" channels) get a gate-and-beam picture with the four blades: drag a blade's ends to push it in and angle it, its middle to move it all, and turn the whole system with Rotate. Open puts them all out. Blades home out and straight.
- **Beam shows zoom (with its beam angle), focus, iris and frost**, whichever the selected lights have.
- **CTO / CTC lives in Colour** (Colour temperature). **Gobo** is just gobos and prisms. **Position** adds Pan and Tilt sliders (in degrees), Centre, and the movement channels: pan / tilt spin, movement speed and the like, with their settings as buttons.
- **The playback strip is tidier.** Smoke & FX and House share one column with tabs. Nothing hangs under GO and Back (the show clock is on the status line above them). The cue stack's header fits, and Looks has more room.
- **Programmer: Position now sits above Follow.**
- **Channels: every labelled setting is a button.** Control, gobo rotation, shutter, spin and so on. Tap one to jump to it; the fader is still there for anything in between.
- **Pan / tilt spin channels home to "no spin".** "Pan Spin", "Tilt Continuous"… are no longer read as pan or tilt. Every channel with labelled ranges homes to the value that does nothing ("stop", "no rotation", "no function"), or else the library's own home value. Patched lights are re-homed when the library loads.
- **Colour: search LEE and Rosco filters** by number or name (106, R27, congo, half ctb) instead of a fixed list. Save your own colours under **My colours**.
- **Effects: Create your own.** Pick any channel of the selected lights and swing it between two values, with a shape, speed, size and spread.
- **Elgato Stream Deck + support (replaces the Ajazz AKP05E).** Plug it in and press Connect in Settings → Stream deck. After that Kinelight finds it by itself.
  - The 8 keys show what they do and light up when it's on: GO, Back, Blackout, Tap, Record cue, Clear, Highlight and Stop effects to start with.
  - The touch strip shows the loaded piece (waveform, cues, playhead) with each dial's job and level along the bottom. Tap to jump there, swipe to move along, hold to follow the playhead.
  - Dial 1 zooms the track (press: follow the playhead), dial 2 scrubs (press: play / pause), dial 3 is the grand master (press: blackout), dial 4 the sound (press: mute).
  - Every key and dial can be changed. Elgato's own Stream Deck app must be closed while Kinelight uses it.
- **Every light now has the same home.** Pan and tilt sit at 50%, the dimmer is out, the shutter is open and the colour is white (RGB/W full, colour wheel open, CMY out). The gobo is open, the prism is out, zoom and focus are halfway, and everything else is 0. Lights you've already patched are re-homed when the show opens. Pyro & SFX are unchanged.
- **Lights with no dimmer channel (RGB, RGBW…) get a virtual dimmer.** It's out at home, and changing their colour doesn't switch them on, so they behave like any other light. The dimmer, Full / Half / Out, faders, effects and Highlight all work on them. The Programmer labels it "Virtual dimmer". Existing looks and cues play as before.
- **The bridge has more memory,** so importing the whole Avolites library doesn't crash it.
- Channels named just "Dim" are now recognised as the dimmer.
- **Fixed: Act 3's house, fade and Spotify never followed Coffee.** Coffee is a piece with no cues and a Follow of 80 s from when it starts.
  - Its countdown didn't start when the piece did (fixed earlier today).
  - Skipping within it didn't re-time the countdown, so after a skip the follow came at the wrong time or not at all. Now skipping re-times it.
  - Skipping back into the piece from the lines it led to puts the show back on the piece, so they run again when it gets there.
  - Skipping past the follow point runs them straight away.
- **The show timeline in show mode is clearer.**
  - Dark like the GO panel, with solid blocks and big Q numbers.
  - What's playing glows and fills as it goes; what's coming is dashed.
  - What has played fades away over half a minute, then it's gone.

- **Show timeline on the right is a calendar of the show.**
  - Every Q is a block as long as it runs, with its Q number. What has run (every GO, remembered until Clear) sits above the red now line; what's coming (estimated, dashed) sits below.
  - It's most zoomed in right at the playhead and zooms out further away, on a smooth scale: up to 10 minutes ahead, or more at the top for what has run. Overlapping Qs sit wide, each a little in from the one under it. The one that's live glows.
  - + / − or scrolling sets how close-up it is; the mouse magnifies a little where it is.
  - A piece's first cue starting on its own timeline isn't counted as a second GO.
- **The timer sits in the bottom-right corner** (Mac and iPad) and never blocks the screen. It shows the countdown, its name, when it ends and Skip to end; click the time to make it smaller or bigger. At zero it pulses "Timer finished" with Close.

- **Fades follow on from a track.**
  - A Fade with no Q chosen now fades whatever is playing from the lines before it (the track or file it follows on from), so a track with a Follow into a Fade just works.
  - **Fixed:** a piece with no cues and a Follow counted "from when it starts" never set its follow off. It does now.
  - To fade a track while it plays, set the track's Follow to "from when it starts" with the seconds to wait. "After it ends" follows once the track has already stopped.

- **New running-order item: Fade.** Add fade, or drag it in, then choose what it fades:
  - **the sound of a Q:** any piece, audio or video step, or Spotify step, picked by its Q number (for example Q58);
  - **or the house lights**, to a level (0–100 %) over a time.
  - **Stopping at silence:** a fade to 0 can stop the sound at the end; the volume is put back for next time.
  - **Pause:** the fade holds still while the show is paused.
  - **Spotify:** Spotify fades go through its AppleScript.
  - **Like everything else:** it has Follow, Pop-up and Time, its length shows on the timelines, and it has its own colour (pink) in Settings.
  - **Moving things:** it remembers the item it fades, so the Q number stays right when you move things round.

- **Spotify never takes over the screen.** Every Spotify script hands the front back to the app that was in front (Kinelight): straight after its first command, which may open Spotify, and again at the end.
- **Spotify items are Spotify green and timers teal everywhere.** That covers the row, its Q number and tag, the drop slots, the drag ghost and the tracker. Before, these two kinds fell back to the house colour.
- **The show timeline on the right shows at most 10 minutes from top to bottom.** Zooming out stops there.

- **Show timeline on the right, simpler and zoomed where it matters.**
  - No names, just times, each with a pill in the item's colour. Every GO shows its time; what's coming shows when it's due (~, or ⏰ for a set time). GO times close together are spaced out so they don't overlap.
  - A lens: it's most zoomed in right round the playhead and eases out further away. Moving the mouse over it zooms in a little round the pointer.

- **Spotify (AppleScript), new.**
  - **Settings › Spotify AppleScript:**
    - choose which Spotify app to control: the copies found on this Mac are listed, for example "Spotify" or "Spotify Old", or type another name;
    - Open Spotify, see what it's playing, previous / play-pause / next, and a volume slider;
    - save the playlists, albums or tracks the show uses (name + Spotify link);
    - every AppleScript Kinelight runs is listed, with Run buttons to try the simple ones.
  - **Shows › Add Spotify:** a running-order item that can play a playlist (saved, or a pasted link), play and fade in, resume, pause, fade out and stop, fade to a volume, set the volume, next / previous, shuffle on/off, or open Spotify. It has Follow (after its fade, or from when it starts), Pop-up and Time like everything else, and fades show their length on the timelines.
  - **How it runs:** the bridge only runs its own fixed scripts with checked values (links, 0–100 volume, seconds), so nothing else can be sent to AppleScript. The first time, macOS asks to let Kinelight control Spotify. Restart Kinelight for the bridge part.
- **Show timeline on the right:**
  - it starts zoomed in round the playhead;
  - every GO (cue, piece or step; by hand, by follow or by the timeline) is recorded on it with its time and name, and remembered across refreshes;
  - a **Clear** button at the top wipes it.

- **Timer window:**
  - **Skip to end** jumps the whole show to the end of the timer, everything in step.
  - **× while it's running** tucks it into a picture-in-picture in the bottom-right corner that keeps counting; click it to make it big again. At zero, × or Close closes it.
  - The iPad window has the same controls; its Skip to end skips the show on the Mac.
- **Pause holds the whole timeline still.** While paused, every progress bar, countdown and fill stays exactly where it was. On carrying on, everything that has run, every countdown and the timer move on by exactly the time it was held, so going back and forth after a pause stays in sync. A skip made while paused counts from when it was made.
- **iPad Show view: house lights window.** Next to the cue list, each house zone's fader is shown as it really is right now, moving through fades, with a dashed mark where it's heading.

- **The timer pops up as a window as soon as it starts** (Mac and iPad). It counts down big and holds still while the show is paused. At zero it says "Timer finished" and shows Close (and ×). It keeps counting even if the show moves on, until it's closed. Panic or Clear closes it.
- **Skip keys move everything on the timeline.** While the show runs, , and . (⇧ for 5 s) skip the whole show, not only a playing track. That includes timers, waits and house fades, so a timer can be skipped back and forth.
- **The show timeline on the right is now to scale and zoomable.**
  - Time runs down the page and the red line is now.
  - Every row sits at the time it goes: solid where it ran, dashed and ~ where it's estimated, ⏰ for a set time.
  - Every GO is ticked at the time it happened.
  - A timer is a teal band from when it started to when it's due to finish, with both times on it.
  - Scroll over it, or use + / −, to zoom from a minute-by-minute view out to the whole show.

- **Timers count down everywhere.**
  - Its box on the GO panel tracker counts down ("Timer · 4:32 left").
  - The NOW line shows the time left.
  - The show clock on the right shows when it started and when it's due to finish (→ 19:25:30).
  - The iPad Show view shows the countdown big in the NOW line, with "started 19:20 · ends 19:25", and the countdown on its tracker.

- **Follows work from every kind of item.**
  - **Fixed: a cue's follow could be lost at the end of a track.** The lights letting go at the end of a piece also cancelled any cue follow still counting down, so the house change (or whatever came next) never went. Now only loading or skipping back cancels them.
  - **Fixed: some pieces wouldn't start when GO or a follow reached them.** Pieces with no "Play with first cue" setting (older and imported ones) were left silent, so their own follow never came. They now play unless that box is unticked.
- **A running timer counts down on its own row** ("4:32 left"), large in show mode.

- **New running-order item: Timer** (Add timer, or drag it in).
  - **Setting it:** set how long it runs (minutes and seconds), or a time of day to run until (for example 19:25).
  - **Running:** it starts as soon as its line runs. It fills its row and its box on the tracker as it counts down, and shows on the show clock.
  - **When it's over:** a "Timer finished" pop-up appears with a close (×) button.
  - **Follow and Pop-up:** it can have a Follow, counted from when the timer ends (or from when it starts), and a Pop-up like any other item. It has its own colour in Settings.

- **Fixed: the pop-up never showed for audio and video steps.** The show wasn't told when a step's file finished. Now it is, so the pop-up (and anything waiting on the file's end) works for audio and video as well as pieces and house lights.

- **Pop-up on any cue, always next to Follow.** It is shown whether Follow is on or off. With Follow on as well, the pop-up appears when the item finishes and the follow still goes on by itself (the pop-up closes when the next line runs). Pieces, audio, video, house and wait rows each have a Pop-up switch, and so do lighting cues in the cue table (next to Follow, when Follow is off). When the item finishes, a pop-up shows what's next and that it's waiting for GO:
  - piece or file: when it ends;
  - house or cue: when its fade is done;
  - wait: when it's over, instead of going on by itself.
- **Set a time of day on a row** with the Time button on steps and pieces (for example 19:30 for doors).
  - The show clock on the right plans that row for then, never earlier (⏰ marks a set time), and every estimate after it counts on from there.
  - When the show is standing by on that row and the time comes, the pop-up says "It's 19:30", waiting for GO. It doesn't go by itself.

- **Show clock down the right of the running order.**
  - Each row shows when it goes. Rows that have run show the real time. Rows still to come show an estimate (~), with every follow, delay, wait, house fade, file and track length, and interval added up. A line that waits for GO is guessed to go straight after the one before.
  - A red "now" line moves down through the rows with the time, and a box shows the time now and when the show should end.
- **Pop-up cue.** Next to Follow on pieces, audio, video and house rows (while Follow is off). When that item finishes, the next piece is loaded and a pop-up fills the screen showing what's next and that it's waiting for GO. Space or GO closes it and carries on; "Not yet" closes it without going.
- **Progress bars don't stop when the next cue starts.** Each row's bar fills from when that row ran, for as long as it lasts, so a house fade or file still going under the next cue keeps showing its progress to the end.

- **Audio and video steps show their waveform on the tracker** (Mac and iPad), like a piece. The sound of an audio file, or of a video's soundtrack, is drawn inside its box in the step's colour: coming up, playing, or faded after it has finished. Waveforms are worked out in the background for every file in the running order.

- **Skip buttons stay in time, every press.** The skip keys (, and . with ⇧ for 5 s), the phone and any timeline now move the whole show as one clock. Everything that has run, every countdown and the line that's live shift by exactly the same amount, so repeated skips stay in step. The house lights only change when they'd really be different, so skipping no longer makes them jump about. Skipping back to the very start of a piece stays in the piece. Skips while the show is paused move it too.
- **The previous track stays on the tracker, faded** (Mac and iPad), with what has run to the left of the playhead and what's coming to the right. Before, a finished track disappeared.

- **Everything is linked when you skip.** House changes, audio and video steps, waits, breaks and pieces all sit on one show timeline with the cues. Skipping anything that plays moves the whole show by the same amount, exactly as dragging the GO panel does. That includes a piece on its timeline or strip, an audio or video step, or a skip from the phone. So with a house fade over the end of a track:
  - skipping the track back undoes the fade, and the show's place goes back to the track;
  - skipping forward brings the fade back part-way;
  - later lines run again when the show gets to them.

- **iPad: zoom the Show view tracker.** Drag up on it to zoom in and down to zoom out, or pinch. The playhead stays in the middle, and it shows how many seconds are across the screen. Double-tap goes back to 90 s; the zoom is remembered on the iPad.

- **Skip back and forth across the whole show on the GO panel tracker.**
  - **How:** click to go to a moment, or drag (or scroll / swipe sideways) to slide the whole show past the playhead, then let go. While you slide, the tracker shows what has run, what's running and what will follow on, and a box shows where you'll land (for example "−22.5 s · House up · Preshow · 6.2 s in").
  - **Where you land:** the line that should be live at that moment is worked out from every delay, wait, fade and file length. Going back uses the times each line really ran. The show then carries on from there, part-way in:
    - a piece plays from that point, with the right cue live and its follows re-timed;
    - an audio or video step plays from that point;
    - a house fade or a wait has that much already gone.
  - **Everything that overlaps at that moment is put back, not just the live line.**
    - A piece or audio/video step still playing under a later line plays from the right point.
    - A house fade part-way through jumps to where the fade had got to, then finishes the rest. If you slide back into the middle of a transition (say a track ending while the house comes up), you land in the middle of it.
  - **Going forward** crosses lines that follow on by themselves; a line that waits for GO is as far as it can go.

- **Clear button** (under Panic in the GO panel). It first saves a full backup of the show to the showcontrol folder, quietly. Then it:
  - resets the running order to the top: no cues done, all follow, wait and cue countdowns cancelled, any pause let go, the playing piece or step stopped;
  - deselects everything (timeline events, the open piece).

  The lights stay where they are; Panic is still the button for those.
- **GO panel taller, with Pause / Panic / Clear in one column at the side.**
- **The GO panel tracker always shows a time frame**, as on the iPad: a line every 5 s with its time (the track's time while a piece plays, otherwise seconds from now), the playhead in the middle, and whatever is playing or coming up.
- **Show mode piece strips:**
  - the strip always shows the whole piece left to right, with no hover zoom and no zooming in while it plays (the GO panel is the close-up);
  - click or drag on a strip to go to that point. In the playing piece it skips there. On another piece, the show runs from that piece and then skips to the point you clicked.
- **Skipping moves the show with it.** Skipping back or forward in a piece (timeline, GO panel, strip, phone) makes the cue live at the new point the current line, so done and still-to-come cues show correctly in show mode and on the remotes.
- **iPad: full-screen tracker.** A full-screen button sits on the Show view tracker. It fills the whole screen (Safari's bars hide where the iPad allows it); tap again to come back.

- **Timeline: arrow and box tools.** Two new buttons sit next to the transport.
  - **Arrow (V):** click an event to pick it and drag to move it. Shift-click picks more than one.
  - **Box (M):** draw a box over the lanes to pick every event it touches. Click events to add them or take them out; shift keeps what's already picked.
  - **Changing picked events together:**
    - move them by ±0.1 s or ±1 s, or drag one to move them all;
    - set the fade (Fade 1/2/3 s or Snap), delay and follow for all the picked cues;
    - set fade in/out for blackouts and effects, and the fade for house events;
    - delete them all (or press Delete). Esc clears the selection.

- **Follow off means wait for GO, house included.** Before, a house change straight after a piece went by itself with the next piece's first cue, even with its Follow off. That was a separate "With … first cue" switch, which has been removed. Now every house change is its own numbered line, and it runs automatically only when a follow leads into it. Otherwise it waits for GO.

- **Follow from start or end, on everything.** Every follow can count from when the item starts or from when it finishes. Click the word next to the delay to switch:
  - house changes: from the start, or after the fade;
  - audio and video: from the start, or after the file ends;
  - pieces: from the start, or after the track ends;
  - cues: from the start, or after the fade (button next to Follow in the cue table).
- **Every delay adds up.** In a chain, each delay counts from the item before it: the follow, the next cue's own delay, a house fade, a file's length. The tracker now shows the next cues in a running piece with their own delay as a red band. On a skip, the times are worked out again with the same rules.
- **Pause holds everything.** It freezes all of these where they are:
  - follow and wait countdowns, and cue delays;
  - light fades and effects;
  - house-light fades;
  - the playing piece or step;
  - the countdowns and trackers (Mac, phone and iPad).

  Press Pause again to carry on with exactly the time that was left. GO or Panic while paused moves on from there.

- Tracker (GO panel and iPad): the playhead always stays in the middle (the iPad shows three times as much — 90 s). Laid over the track is everything that will go by itself from here, each at the moment it starts: house changes as boxes with their fade ramping up or down ("House up · Show"), waits, audio steps, and the next piece's waveform — with the delay before each shown in red — and anything already running (a house fade over a still-playing track) filling as it goes, then fading away. Blackouts, effects, pyro and looks carry a letter (B / UP, E, P, L). Pausing freezes the whole tracker.

- The GO panel tracker and the iPad's Show view now draw the same way: zoomed in to 30 s around the playhead and following it, with the track's waveform, every cue as a line with its fade as a ramp (after its delay), blackouts / effects / pyro with their up-flat-down shapes, trimmed parts darkened, and the next automatic GO as its delay, a red line with its Q number and countdown, then its fade. A track still playing under a later line dims. The overlay pill has gone from both. Click the tracker to skip (it maps through the zoom).
- Show mode: an open piece shows its cues as pills that wrap — red until they've run, then green, with the current one glowing.

- iPad: a Show view (it switches to it by itself when the Mac goes into Show mode, and back after). The top half is the tracker — NOW and STANDING BY in big letters, the playing track's waveform with its cues and playhead (dimmed with what's running laid over it when a later line runs on top of a still-playing track), the next automatic GO marked with its delay and fade, and the red countdown — with GO, Pause, Panic and Up / Down cue beside it. The bottom half lists five lines: the two that ran (and how long ago), what's running now, what's standing by and what's coming up. Needs a Kinelight restart.

- Phone: the Run page is just the GO panel, its timeline and Pause / Panic / Up cue / Down cue (the playlist and the master have gone). On the Cues tab the running item sits at the top of the screen (it jumps there when you open the tab and as the show moves on), at double height, with a finer waveform behind it.

- GO panel: a track still playing under a later line stays full size and just dims, with what's running laid over it as a tab ("House lights going up · Preshow · 5 s fade", "Waiting 10 s"…) that fills as it goes. The next automatic GO shows on the track as its delay (hatched red, with the seconds) followed by its fade (a ramp), and when the show moves on, what's running slides in from the right.

- Panic: once fades the lights and sound out over 5 s; pressed again straight away (double tap Esc, or the button) the fade speeds up to 1 s from wherever it has got to.

- GO panel is twice the height with lanes: what's running now is on top (big name and its own progress bar); when a track is still playing under a later line it shrinks and dims into a lane underneath (with "still playing · … s left") until it finishes; the next automatic GO is marked on the track and STANDING BY sits along the bottom.

- GO panel timeline shows layers: whatever is still playing stays on it (an audio step keeps its waveform while later lines run, with a "♪ … s left" tag), the next automatic GO is marked as a red line where it lands on the track ("Q4 · 30.0 s"), and a piece's cues show as ticks. Skipping audio the show has already moved past doesn't re-trigger its follow.

- Skipping keeps the show in time, wherever the skip comes from (GO panel, a timeline, the phone): an audio / video step's follow is re-counted from the new point (from its end, or from its start if set that way); in a piece, earlier cue auto-follows are dropped and the cue live at the new point has its follow re-timed in track time (or runs straight away if it was skipped past) — unless the next cue is on the timeline, which runs it itself.
- A piece's cue that's run by its timeline now follows on when what comes next isn't on that timeline (e.g. the last cue following into the steps after the piece).

- Phone: the Run tab has the show playlist under the buttons; Up cue / Down cue (and ↑ ↓ in show mode) move what’s standing by a whole item at a time (a step or a piece — not the cues inside pieces) and the playlist (and the Cues tab) glides to it; when the show moves on it follows what's running. The waveform behind pieces and audio steps is easier to see (green for pieces, the step's colour for steps).

- Phone: the show list is only rebuilt when something in it changes, so the countdown bar runs down steadily and the standing-by flash no longer stutters. Each piece and audio / video step has its waveform faintly behind it (the running one stronger, filling as it plays), and the Run tab draws a step's audio as a waveform with how far it's got (pieces still scroll their cues past the playhead).

- Phone: House tab has every zone as a column fader side by side (no scrolling) — drag a column up or down, ▲ ▼ fade it at its own times; each column's fill follows the real level as it fades, with a dashed mark where it's going. All the bottom tabs fit without sliding. The Run tab shows the running piece's waveform with its cues coming up past a playhead in the middle, and has just GO, Pause, Panic, Up cue and Down cue (Back, Back a cue and Blackout are gone). The show list shows breaks as gaps.

- House lights faders move in real time: on the House lights screen and on the phone, each zone's fader follows the real level as it fades (from a preset, the running order, the phone or the screen), with a dashed mark showing where it's going.

- Panic no longer blacks out: it stops the cues, follows and sound and releases every light (the cue stack fades to nothing over 3 s, effects stop) so the show can simply start again. No key labels on the GO panel.
- The running piece's strip draws its fades: each cue's ramp across its fade, and the up / flat / down shapes of blackouts, effects and pyro.
- Phone: the show list now shows just pieces and steps (no individual cues) with Q numbers and lengths. What's running is big and fills as it goes, what's standing by glows and sweeps (flashing red when a follow will start it), finished items dim, and the hand-over line under each item counts down in red. The list keeps the running item in view. The bottom menu slides left and right.
- House lights fades show live: on the House lights screen each zone has a level meter moving in real time, and the phone's House tab shows each zone's live level (now → target) as it fades.

- Panic fades the lights and the sound out over 3 s, then stops (Lights back fades them up over 3 s).
- \ swaps between Edit mode and Show mode on the Shows screen.
- Kinelight remembers the screen you're on (and the open piece on Shows), so a refresh brings you back to it.
- Running the show safely: Play from here / Run now / GO cancel anything still counting down from before (a follow, a wait, a cue's auto-follow), a piece's track ending only follows on if the show is still in that piece, and skipping within a piece drops pending cue auto-follows (the timeline runs the cues from the new place) — so nothing behind you can fire later.
- Phone remote: the Run tab has the same GO panel — NOW and STANDING BY with Q line numbers and a red countdown bar, Pause / Panic (Lights back), Back a line and ▲ ▼ stand by. The cue list shows Q line numbers and has ▶ from here on each piece (tap twice). New House tab: presets, and every zone as a fader (drag to pull) with Fade up / Fade out at the zone's own times. Needs a Kinelight restart.

- Show mode keys: Space GO, P pause, Esc PANIC, ← back one line (live), ↑ ↓ move what's standing by (nothing runs). Panic stops everything moving by itself and fades the lights out over 2 s — looks, positions and the show's place don't change; a Lights back button (or B) fades them up again. The Back and Top buttons are gone from the GO panel (Pause and Panic stay).

- GO panel redesigned (along the lines of a QLab-style GO area): GO on the left; in the middle a full-height dark timeline — the running track's waveform (click to skip) or what's coming up scrolling past — with what's running in big letters on top (Q number, name, time left) and what's STANDING BY underneath (with the countdown, and a red bar when it'll go by itself); Pause / Esc / Back / Top on the right.
- Show mode shortcuts work straight away (focus is cleared when you switch), and the checklist appears in show mode until it's ticked so the first GO isn't silently blocked.

- Show mode: a Play from here button on the right of every row (steps and pieces) — the show carries on from that line.
- GO panel bar: while a track or step audio / video plays, its waveform is drawn inside the bar (click to skip); otherwise what's coming up next scrolls through it. It fades between the two as the show moves on.

- Show mode rows are thin and read-only: Q number, what it is (HOUSE / AUDIO / VIDEO / WAIT), the title in big letters (the step's name, or House → preset), and its length or fade; audio / video keep their timeline underneath. Run now, the follow switches, delays and note fields are hidden there (follows stay as set and the line under each item still says how it hands over); pieces lose Run from here / Open / Follow too.

- Running order animations: a piece shrinks back and its strip zooms out when its track ends; while a follow counts down, the next thing grows to full size with a preloader sweep and a red bar running down the countdown, and (in show mode) scrolls to the middle.
- Show mode hides file names and track details; pieces show their length (trimmed length if trimmed). Audio / video steps show as a timeline (waveform and playhead) everywhere.
- Media: a Trim button right after each piece's details; pieces are green once trimmed and red while they still need trimming.
- Show mode's keep-in-the-middle scrolling no longer shifts the menu bar.

- The GO panel stays fixed just below the menu bar while the running order scrolls.
- The NOW bar is a timeline: click or drag to skip within the running piece's track or a step's audio / video. The lights chase to the new place, timeline events carry on from there, and follows are re-timed (skip to the end and the piece's end blackout and follow still happen). Trimmed parts show hatched.
- Show mode keys: > or → GO, < or ← back, P pause, E or Esc stop, ⇧↑ top — shown on the buttons.

- GO panel: Pause (holds the track, step audio/video and any follow countdown — press again to carry on), Esc (stops everything where it is; lights stay), Back (one line back, live) and Top.
- Show mode keys: → or > GO, ← or < one line back (live — what goes out to the rig changes), P pause, Esc stop.
- The running line grows to about three times its height as it starts; in show mode it's kept in the middle of the screen. A running piece's strip goes tall and zooms in on the playhead, which stays in the middle while the cues go past.

- Trim trims the whole piece (song, back-wall video and rehearsal video) and shows the audio at full quality: the whole track on top, and a close-up below that zooms in on Start or End (pick one) so it can be set exactly — click or drag, ← → nudge 10 ms (⇧ 100 ms), scroll to zoom.
- Delays show as a red line across the running order that runs down to the next item (waits fill red too).
- Shows: Edit mode / Show mode (top right). Show mode locks to the current show's running order — no show picker, no sidebar, no delete buttons — just GO and the running order.

- Media › Trim (on a piece's song, or its video when it has no song): drag the start and end on the waveform or type them, listen from the start or to the last 5 s, and save. The piece then starts and stops there (its end counts as the track ending, for the blackout and follow); its timeline keeps the file's times with the trimmed parts greyed out. Remove trim puts it back.

- GO now runs the running order line by line: every step and cue has a line number (shown on the pills, the rows and the cue lists), GO runs the next line down, and every follow — from a step, a cue or a piece's track ending — goes on to the very next line. Run now / Run from here / a cue fired from a timeline all set the show's line, so it always carries on from there. A piece with no cues is a line of its own (it plays its track).
- Steps can now go inside an act: drop on the act's name for the top of the act (before its first piece), on a piece for before/after it, or anywhere in an empty act. Pre-show / Interval / Post-show stay outside.
- Top also stops whatever is playing.

- The running order keeps itself up to date: every cue is filed under the piece whose timeline it's on (cues left filed under a piece they were first recorded in — e.g. one that used to open Act 1 — made GO load and play that piece instead), steps after a piece move with the piece into another act, and steps whose piece was removed move to the gap before their act instead of disappearing. This runs by itself whenever the show changes.

- Pre-show, intervals and post-show always run in the order they're listed: house changes there no longer wait for the next act's first cue (that option now only shows for a house change straight after a piece).
- Clicking or loading a piece no longer moves the show's place (it used to set the next GO to that piece) — it just blacks out the stage for it.
- GO panel: Top button — back to the top of the show, so the next GO starts from the beginning.

- Follows run through the whole running order: a house change set to go "with the first cue" only does that when nothing that needs a GO comes after it — otherwise it runs in sequence like any other step, so a pre-show chain no longer jumps straight to Act 1. Breaks are skipped by follows.
- Run now / Run from here also count as starting the show (the checklist doesn't stop the follows that come after).
- The next thing in the running order flashes red while a follow is counting down to it.

- Running order (right): a GO panel pinned at the top — GO, what's running now with a progress bar and time left, what's next, and a countdown bar when it will go by itself. Whatever is running fills its background as it completes (steps in their colour, pieces green); follow lines count down ("next in 3.2 s").
- The checklist only shows on the left; the right shows the whole running order (no dimming there).
- Clicking a piece on the left while in the running order scrolls the right to it (highlighted) instead of opening its timeline — use Open for that. GO no longer jumps the right side into the live piece's timeline while you're on the running order.
- The Shows sidebar scrolls on its own, with the Add buttons pinned at the top.

- Add break: a little gap in the running order (nothing runs; follows go straight past it). Drag it anywhere like the other steps.
- Run now carries on as in the show: running a step from the running order (or the phone) sets the show's place there, so the next GO and any follows continue — the rest of the steps, the next piece's first cue and its house change. Pieces get "Run from here" (from their first cue).
- Light mode: link buttons (Open, Run from here, Start with the usual questions…) were white on white — now readable.

- Reorder steps inside Pre-show, an Interval, Post-show or after a piece: drag a pill onto the top or bottom half of another and it goes before or after it (▲▼ also step past neighbours first).
- Follows carry on across acts and intervals: a cue that auto-follows into the next piece now goes through the steps in between (interval house lights, audio, waits) instead of skipping them, and steps run in running-order order.
- High contrast is on by default (turning it off is remembered).
- Song waveforms are green in Shows — the running order strip and the piece's timeline.

- Running order dragging rebuilt on pointer events: press and drag any house / audio / video / wait pill on the left (or an Add button) and a space opens where it will land, with a label following the mouse — between pieces, into Pre-show, an Interval or Post-show, onto the left or right running order. A press without moving is still a click.
- Follow on / off switch (with delay) at the right of every step and every piece; when on, a line between items says how the hand-over goes ("audio ends · 5 s delay · next goes by itself"). Delays count from the end of the file / the fade / the track. A piece's follow runs when its track ends.
- The end-of-track blackout no longer resets the cue position.
- Pieces with cues: double-height strip, green waveform, cues as lines; hover zooms in and follows the mouse.
- High contrast button is solid when on.
- Pre-show checklist above Pre-show: questions to tick (start with the usual ones, edit, add, remove, reset). Until every one is ticked the running order below is dimmed and the first GO won't start the show.
- Right-hand running order rows no longer show drag handles.

- Light/dark: your choice is remembered; Stage and Control are always dark; Busk has its own light/dark switch (top right, remembered).
- Running order: each piece shows its timeline at a glance — one line with the song's waveform and the cues, looks, blackouts, effects, pyro and tracking over it, plus the playhead while it's loaded.
- Media: no player box — click anywhere on a waveform to play from that point (click again to jump); videos pause/carry on when clicked. Files not on a piece yet show their real waveform as a preview.

- Running order: Add wait — a step that waits a number of seconds, then the next step or cue goes by itself.
- Follow on every running-order step (→ seconds): the next step or cue goes by itself after that long (audio/video can count from when they finish). Pressing GO yourself cancels a pending follow.
- Running order colours: house, audio, video and wait steps are solid coloured pills; set each colour in Settings › Running order colours (also used on the cue sheet and the phone).
- Cue sheet now prints the whole running order: pre-show, steps between pieces (with how they run and follow), intervals with their length, post-show, split fades and delays.
- The phone's cue list shows the whole running order too (pre-show, intervals, post-show and steps in their colours); tap a step twice to run it. Needs a Kinelight restart for the phone part.

- Drag the Add piece / house lights / audio playback / video buttons onto the running order on the right: a space opens where it will go (before or after a piece, in Pre-show, an Interval or Post-show) and it's added there. Clicking them still works as before.

- Running order gaps outside the act boxes: Pre-show (before the first act), Interval (between acts) and Post-show (after the last act). Drag house lights, audio and video into them, onto pieces, or use ▲▼; post-show steps run one per GO after the last cue. Their media goes in Pre-show / Interval / Post-show folders.
- Interval timer: set the length in minutes, Start, and it counts down (then counts up in red when over); it also shows in the show clock.
- Acts can be moved earlier or later (▲▼ on the act). Deleting an act keeps its house/audio/video steps (they move to the next gap).
- Snap cues (no fade) are a square box on the timeline that grows to fit its name (as are snap blackouts and pyro with no length); fading cues are as wide as their fade.
- Stage: trusses and curtains are tiny pills; the selected one's details show underneath.

- Effects, blackout and pyro pills draw their intensity shape: ramp up over the fade in, flat while running, ramp down over the fade out.
- Snap remembers the fade times: switching a cue, blackout or effects pill back to Fade restores the times it had before.
- The effects hover pop-up no longer shows the description text (the blackout one keeps its instructions).

- Timeline hover pop-ups (cues, blackouts, effects) always stay inside the timeline box: they go below the pill, or above, or beside it, whichever fits, and are nudged in from the edges.

- Blackout and effects pills on the timeline now cover their whole span: fade in, length and fade out, with the fade drawn inside the pill. Dragging the right end sets where the fade out finishes.
- Hovering a blackout or effects pill shows a pop-up: Fade (1/2/3 s) or Snap, Blackout / Lights up or the effect action, a plain description of what it does, and tips.

- Timeline effects events (stop, pause, slow ×2, speed ×2) are now overrides: they only act while their pill is running, then the effects come back as they were. Seeking resets them.
- The House lane has been removed from the timeline (house lights live in the running order).
- Every piece starts and ends in a blackout: loading a piece between pieces with the playhead at zero blacks out the stage, scrubbing before the first cue shows a blackout, and the stage goes dark when a track finishes.

### New
- **House lights** (new screen in the menu). Add house channels in any universe — a start address and how many, or
  typed like `2.1-24, 2.101` — as dimmers, 16-bit dimmers, RGB, RGBW or warm/cool. Each channel has a curve and a
  min / max. Put them in **zones** (Stalls, Circle, Aisles…) with their own fade up / down times, and choose whether
  each zone ignores Blackout (the default), follows it, or is a **safety** zone that never drops below its minimum.
  **Presets** (Preshow, Show, Interval, Out) set every zone at once over a fade, a **House master** sits over it all,
  and a big **House Full** button takes everything to full for emergencies. Fades run in the output engine, so they
  carry on whatever screen you're on. A universe map shows fixtures, house channels and clashes.
- **House lane** on the timeline: drop a house preset on a song, with its own fade if you like.
- **House** block on Control: presets, the House master and House Full.
- **History.** The clock button next to Undo / Redo (or ⌥⌘Z) lists every change this session with what it was
  and when — click one to go straight back to it. Later steps stay until you change something, so you can go
  forward again.
- **Pyro & SFX on the timeline, channel by channel.** Choose a unit or a group in the Pyro & SFX lane and add it,
  then click the event: underneath you tick which channels fire, at what level and for how long, each with its DMX
  address. The event on the lane shows the channels and addresses it fires.
- **Fixed and timeline channels.** Each Pyro & SFX device's channels are marked Timeline (haze output, each circuit of
  a switch pack), Fixed (a hazer's fan, a spark machine's height — set once on the Pyro & SFX screen and left alone),
  Safety (sent by itself while armed) or Not used.
- Switch packs and firing modules get a FIRE button per circuit on the Pyro & SFX screen.
- **Disk** (new tab in the side menu). First choose a **show folder** on the Mac; Kinelight makes Shows, Autosaves
  and Media inside it. **Save** and **Save as** put the show in Shows/<date>/. **Open** lists every show (and
  autosave) in the folder. **Autosave** every 15 minutes, 30 minutes or an hour into Autosaves (only when something
  changed; the newest 100 are kept). **Collate** copies every piece's song, back-wall video and rehearsal video into
  Media/<show>/<act>/<piece>/ — the song named after the song, then "Video" and "Rehearsal video". The Media folder
  keeps itself up to date in the background: add a song or video, rename a show, act or piece, reorder pieces or move
  them, and the files move to match a moment later (empty folders are tidied away). Kinelight remembers where each
  file is, so nothing is ever copied twice.
- **Cue timing on the timeline:** click a cue on the timeline and set its **fade up**, **fade down**, **delay in** and
  **delay out** right there (split fades: lights coming up and going down can have their own times).
- **Cue pills show their fade:** on the timeline a cue's pill is as long as its fade (and delays), with the fade line
  drawn inside it. Drag its right end to change the fade. Hover a cue for **Fade** (1, 2 or 3 s) or **Snap**.
- **Effects lane actions:** choose what an Effects event does — **Pause effects** (they freeze where they are), **Stop
  effects** (with how much, %), **Slow down ×2** or **Speed up ×2** — with fade in / out and a length, after which
  they go back.
- **Copy and paste on the timeline:** select an event, ⌘C, then ⌘V pastes it at the playhead (⌘D duplicates it just
  after); drag it wherever. Works across pieces.
- Snap cues no longer say "snap" on the timeline.
- **Media:** click a file anywhere on its card to play it; click anywhere else to stop.
- **Running order:** the Add piece / house lights / audio / video / act buttons are at the top, under Running order;
  steps can be dragged or moved with ▲▼ to the start of any act (above it) or between any pieces.
- **Stop effects by a percentage:** a Stop effects event can stop all of the effects (100%) or take them down part of
  the way (e.g. 50%).
- **Shows:** a piece's timeline is now at the top, then its cue list, then its track and media.
- **Blackout and Stop effects fade:** both get **fade in** and **fade out** as well as their length. Stop effects fade
  the effects away and back instead of cutting them.
- **Fade lines** on the timeline show each cue's up (and down) fade and each blackout's / stop effects' fade in and out.
- **Running order: add piece, house lights, audio playback, video.** Buttons under the running order add a piece, a
  house lights change, an audio playback or a video (after the open piece, or at the end of the last act). Drag house
  lights, audio and video steps onto a piece (after it) or an act's name (the start of the act — between acts).
  House changes go by themselves with the next piece's first cue (or as their own GO); audio and video are their own
  GO step before the next piece, played through the show's sound output and on the video wall. Their files go in the
  act's folder in the show folder as "Between - <name>".
- **Running order:** each piece's cues fold away — click a piece to open its cues.
- **Delete a piece from the running order** (the bin on the open piece, or in the running order): after a warning it
  moves to **Deleted pieces** at the bottom with its cues, songs and videos (in the show folder: Media / <show> /
  Deleted pieces). Restore it from there, or delete it again to remove it for good.
- **Media:** songs play on their card, over the waveform with a progress bar; videos play in their picture — no
  pop-up. The same in the Choose list.
- **Stage:** the trusses & bars and curtains lists are compact — just the names (and how many lights on each bar);
  click one to edit it.
- **Media** (new tab in the side menu): every song, back-wall video and rehearsal video in the show, by act and piece,
  as cards you can play or watch — with a waveform or a frame from the video, length, size, BPM, and whether each file
  is in the show folder, only in this browser, or missing. Search, filter (New, songs, videos, rehearsal, needs
  attention), a running order down the side, and a panel for the selected file: play, open in Shows, replace, show
  in Finder, remove (to Deleted media). **Add media** (or drop files on the page) puts files in **New** —
  Media / New in the show folder — and **Give to a piece…** moves one onto a piece.
- **Shows: Choose or Upload.** Each piece's Song, Back-wall video and Rehearsal video slot now has **Choose** (opens
  the media picker — search everything in the show, new files first, play before choosing) and **Upload**.
- **Deleted media:** deleting a piece or an act (or taking a song or video off a piece) moves its files from Media to a
  "Deleted media" folder in the show folder, in the same show / act / piece folders — nothing is lost. Opening a
  different show file never moves another show's media.
- **Venues** (Stage screen): a new Venue card with **Load venue** and **New venue**. A venue is the stage, bars,
  curtains, video wall, the lights and their patch, groups, universes, house lights, camera tracking set-up and the
  output set-up, saved in the show folder as Venues/<name>/<name>.kinelight-venue (the version before is kept as
  "(previous)"). New venue starts from what's on stage or empty; Load venue lists every venue in the folder (and any
  saved in the browser before). Every Save on the Disk tab also updates the show's venue.
- **Load venue from any file:** Load venue → **Open a .kinelight file…** takes any show or venue file and asks what to
  bring in — stage, trusses, curtains, video wall, lights & patch, groups, house lights, camera tracking, output set-up,
  and from show files also looks, presets and shows / cues. Venue parts are ticked by default. It can keep what you
  bring in as a venue in the show folder (Venues/<name>). Venues already in the folder use the same screen.
- **Moving pieces moves every file.** Songs and videos that went into the show folder before Kinelight kept its list
  of where each file is are now recognised by name and size and moved with the piece (they were being left behind
  and copied again). Files only in Kinelight's own backups are copied across on the Mac directly instead of through
  the browser, and leftover duplicate copies go to Deleted media / Duplicates.
- **Saves hold everything:** the show (cues, looks, rig…), the venue (stage, bars, curtains, video wall, universes and
  the output set-up) and the app's settings (look, busk, MIDI, tracking, saved venues…). Opening a save asks whether
  to use its venue and settings too. (Show saving moved here from Settings; the automatic backups are
  at the bottom.)
- **Lights with smoke built in** (Chauvet Vesuvio, Geyser…) keep their LEDs as a light — Control, looks, cues, blackout
  — while their Fog channel goes to Pyro & SFX and the timeline, where blackout and masters never touch it. Pure smoke
  machines (just Fog / Smoke / Haze channels) go straight to Pyro & SFX. New starter profiles: smoke machine with fan,
  low fog, vertical fog jet (RGB), wind machine, bubble machine.

### Changed
- **Faster start-up.** The styling step was reading every file in the Kinelight folder each time it started —
  including about 3.7 GB of song and video backups and the 1 GB built Mac app — and again whenever a backup was
  saved. It now only looks at the app's own code. The dev server also stops watching backups, builds and the website,
  and Start Kinelight finds Node.js faster and opens the browser as soon as Kinelight is ready instead of after a
  fixed 6 seconds.
- Patch: every universe tab shows (they wrap onto a second row instead of running off the side), numbered.
- Light mode: the side menu follows your accent colour, and the selected screen is clearly marked (it was white on
  white with the default white accent).
- Timeline pyro and effects are timed in the output engine, so every channel stops exactly on time.
- Pyro is written to the output last, so nothing else on the same address can lift or drop a fire channel.
- Undo / redo say what they undid ("Undone: Added 2 cues"), and moving the tempo or house levels no longer fills up
  the undo steps.

## 0.2.0 — 5 November 2026

### New
- **Demo mode.** A free demo is the Control page on the festival demo stage: fire looks, ride the faders, press GO
  and watch it in 3D. Everything else — patching, the stage, the library, groups, looks, settings — shows what's in
  each plan, and nothing is sent to the lights. A banner shows the days left and opens the plans.
- Demos come from the website: **Try the free demo** at kinelight.brnzy.co.uk/demo (one per account), or from the
  Kinelight team as a demo code. They end by themselves.
- **Subscribe and the same Mac unlocks** within half a minute — the demo stage stays as it is.
- Account tab: a demo shows what it includes, the days left and See the plans.

### Changed
- Light output stays on for a Mac that was already sending on a paid plan, even if its licence changes mid-session —
  the lights are never cut in the middle of a show.

## 0.1.0 — 5 November 2026

First release.

### Show control
- **Control**: group tiles, the stage plan (or 3D, or a camera), faders with flash, GO and Back, the cue stack, looks,
  smoke & FX and a big Blackout.
- **Busk**: a page of windows you choose — groups, colour, tempo, layered effects, looks, positions and beam — with
  masters and a busk fader.
- **Shows**: acts and pieces with their songs, back-wall video and rehearsal video; cues on the music, a pyro lane,
  live REC, the cue sheet and a pre-show check.
- **Looks & gobos**: describe a look in your own words; washes take the colour, spots take gobos and movement.
- **Pyro & SFX**: arm, then fire — switch packs, flame, CO₂, cold spark, confetti; haze and smoke on a level.
- **Fixtures**: thousands of profiles with exact channel orders, quick patch by typing, Open Fixture Library, Avolites and JSON
  import, a venue's fixture list from a PDF, and your own profiles.
- **Art-Net & sACN**: many nodes, Find nodes, a live network monitor and OSC in and out.
- **iPad & phone remote**, **second screens** and the **video wall** on an extra display.
- **Controllers**: APC mini mk2 out of the box, MIDI Learn for any controller, Stream Deck via shortcuts or OSC.
- **Camera tracking**: follow dancers from a camera or a rehearsal video.

### The stage in 3D
- **Festival demo stage** on first launch (and Settings → Load demo rig): a 20 × 14 m outdoor main stage with a
  16 × 7.5 m LED wall, 104 lights on six trusses, pyro, groups and nine ready-made looks.
- **Outdoor stages**: night sky, a field, the stage roof, PA, a crowd and front of house (Stage → Outdoor stage).
- The LED wall's **Visuals**: built-in moving pictures that follow the rig's colour and the beat.
- Pyro and effects are drawn as they fire: CO₂ plumes, flames, cold sparks and confetti.

### Account
- **Sign in from the app**, choose main or backup Mac, and swap them live from the app or the website.
- **Plans**: Kinelight (control and patching) and Kinelight Pro (everything); screens outside your plan show what they
  are and Upgrade. Plan changes reach the Mac within half a minute.
- **Account tab**: your plan, your Macs, what's switched on, and ideas or problems sent straight to the team.
- Works offline: the licence checks in at least every 15 days.
