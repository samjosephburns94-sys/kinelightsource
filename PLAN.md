# Lumen 2 — Upgrade plan

Goal: make Lumen fast and obvious to run a show with. Type in fixtures, universes and groups in seconds,
see the rig from above (a "magic sheet") or in 3D, drag lights into place, and control groups with a
handful of big, simple controls.

Status key: ✅ built in this pass · 🔜 next pass · 💡 idea

Run it: see `README.md`.

---

## 1. Foundations

| | Feature | Notes |
|---|---|---|
| ✅ | Split the single 45 KB `page.tsx` into modules | `app/_lumen/` — types, store, fixture roles, output engine, stage view, one file per page |
| ✅ | Versioned show state + automatic migration | Old `lumen-state` (fixtures, groups, looks, stage bars) is converted on first load; nothing is lost |
| ✅ | Channel role detection | Every channel is classified (intensity, red/green/blue/white/amber/UV, pan/tilt + fine, zoom, strobe, gobo…) from its name *and* the OFL capability type |
| ✅ | 16-bit pan/tilt | Coarse + fine channels written together |
| ✅ | One output engine | Fixture values → group masters → grand master / blackout → effects → universe frames. The 3D view draws exactly what is being sent |
| ✅ | Batched network output | New bridge endpoint `POST /frame` sends whole universes in one request (~30 Hz) instead of one request per fixture per slider move |
| ✅ | Show file export / import | Download / load a `.lumen.json` backup of the whole show |

## 2. Fixture profiles ("type them in")

| | Feature | Notes |
|---|---|---|
| ✅ | Library rebuilt with real per-mode channel lists | The old index only knew channel *counts* per mode, so OFL fixtures got wrong channel names. Now each mode has its exact channel order, plus pan/tilt range and beam angle |
| ✅ | Profile builder | Type a name and a channel list ("Dimmer, Red, Green, Blue, Strobe") or start from a template (Dimmer, RGB, RGBW, RGBAW+UV, moving head spot/wash). Each channel gets a role dropdown and a home value |
| ✅ | Multiple modes per custom profile | Add/remove modes, reorder channels |
| ✅ | Edit / duplicate / delete custom profiles | Stored with the show and in the custom library |
| ✅ | Fixture type detection | Mover / wash / par / LED bar / dimmer / strobe — drives the stage symbol and smart groups |

## 3. Universes & patch

| | Feature | Notes |
|---|---|---|
| ✅ | Add, rename, delete universes | Delete is blocked while fixtures are patched there (with a "move them" hint) |
| ✅ | Output number per universe | Choose the Art-Net / sACN universe each Lumen universe sends to |
| ✅ | Quick patch | Type `8 x RGBW Par @ 2.1` style command, or use the dialog: quantity, universe, address, name prefix, group, and drop straight onto a truss |
| ✅ | Edit everything inline | Fixture number, name, universe, address, mode; collision warnings in red |
| ✅ | Multi-select in the patch table | Bulk re-address (consecutive), move universe, add to group, delete |
| ✅ | Fixture numbers (FID) | Console-style numbers shown on the magic sheet and used in the command line |

## 4. Stage & magic sheet (three.js)

| | Feature | Notes |
|---|---|---|
| ✅ | Top-down plan view (orthographic) | Magic-sheet style: fixture symbols show live colour and intensity, labelled with FID |
| ✅ | 3D view (perspective) | Orbit camera, stage deck, trusses, fixture bodies and volumetric beams with floor spots, all driven by live output |
| ✅ | Drag fixtures into the rig | Drag from the "unplaced" list onto the stage; drag on the stage to move; snaps to grid and to truss lines |
| ✅ | Trusses / bars | Add, rename, set height, length and depth; drag them in plan view and their fixtures move with them |
| ✅ | Rubber-band selection | Drag a box on the plan to select, shift to add |
| ✅ | Spread along truss | Evenly space the selection along a truss in one click |
| ✅ | Rig lock | Lock the rig during a show so a stray drag only selects |
| ✅ | Point here | Click the stage floor and the selected movers aim there (proper 3D maths, per-fixture pan/tilt range and invert) |
| ✅ | Focus presets | Centre, DS centre, left, right, cross, audience — calculated from geometry |
| 💡 | Import a venue plan image as the plan background | |
| ✅ | Haze control for the 3D view | Bloom post-processing still 💡 |

## 5. Simple control

| | Feature | Notes |
|---|---|---|
| ✅ | One Control screen | Stage on the left, group tiles across the top, programmer on the right, master faders + looks along the bottom |
| ✅ | Select by tapping | Tap a group tile, a fixture on the magic sheet, or rubber-band — the programmer adapts to what the selection can do |
| ✅ | Big intensity fader + quick buttons | 0 / 25 / 50 / 75 / Full, flash |
| ✅ | Colour | HSV wheel, white/CTO presets, LEE & Rosco gel swatches |
| ✅ | Position | XY pad (works for mixed fixtures), "point at" on stage, focus presets |
| ✅ | Beam | Zoom, strobe, and any remaining channels as labelled faders |
| ✅ | Fan | Spread intensity or pan across the selection in one drag |
| ✅ | Group master faders | Every group gets a fader that scales its output — the simplest way to run a show |
| ✅ | Grand master, blackout, release / clear | |
| ✅ | Effects | Pulse, chase, rainbow, circle — size, speed, spread across the selection |
| ✅ | Raw channels | The old per-channel faders are still there in a "Channels" tab |

## 6. Groups

| | Feature | Notes |
|---|---|---|
| ✅ | Create from selection | Select on the stage, press "Group from selection" |
| ✅ | Colour-coded tiles | Each group has a colour shown on the stage and the faders |
| ✅ | Smart suggestions | One click to create "All movers", "All washes", "Truss: Front" etc. |
| ✅ | Order inside group | Order is used for fans and effect phase |

## 7. Looks

| | Feature | Notes |
|---|---|---|
| ✅ | Record look from current state | Captures every fixture's values (or just the selection) |
| ✅ | Fade time | Crossfades smoothly in the engine |
| ✅ | Look buttons on the Control screen | One tap to fire |
| ✅ | Old looks still work | Legacy colour/intensity looks are converted |
| 🔜 | Cue list with go / back and follow times | |

## 8. Quality of life

| | Feature | Notes |
|---|---|---|
| ✅ | Command palette (⌘K) | Jump to any page, fixture, group or look; run actions |
| ✅ | Keyboard shortcuts | `B` blackout, `Esc` clear selection, `⌘A` select all on stage, `1–9` select group |
| ✅ | Lumen 1 fixtures repaired | Fixtures patched in the old version get their real channel order from the rebuilt library on first load |
| ✅ | Dark, high-contrast UI | Easier in a dark venue |
| 🔜 | Undo / redo | |
| 🔜 | MIDI / OSC faders | Map a hardware fader to a group master |
| 💡 | Tablet layout for walking the stage | |

---

## Pass 2 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Looks record and play back exactly | Recording catches a fade mid-way, includes the focus of fixed lights and any running effects; 16-bit pan/tilt fades smoothly instead of jittering |
| ✅ | Stage-map position pad | Drag on a top-down map of the stage and the movers aim at that spot; Spread fans them across the stage. The raw Pan / tilt pad is still one tap away |
| ✅ | Cross, Crisscross and Fan go the right way | Worked out left to right within each bar, so neighbours make X shapes and fans don't tangle |
| ✅ | Apron | Optional depth and width past the downstage edge, drawn in plan and 3D and used by the stage map |
| ✅ | Hanging several on one bar | The whole bar is re-spaced evenly; mixed types alternate (or stay together), with optional groups per type plus odd and even |
| ✅ | Library by manufacturer, then fixture type | Manufacturer list and cards with type counts; search results grouped the same way |

## Next 10 features

| # | Feature | Why it matters | Size |
|---|---|---|---|
| ✅ 1 | **Cue list with GO / BACK** | Run a show in order: each cue has fade-in, delay and auto-follow times, with a big GO button and the space bar as GO | M |
| 2 | **MIDI and OSC hardware** | Map a fader wing or a cheap controller (APC40, X-Touch, nanoKONTROL) to group masters, looks and GO, with a learn mode | M |
| ✅ 3 | **Palettes** | Saved colours, positions and beam states per fixture type. Looks point at palettes, so re-focusing one palette updates every look that uses it | M |
| 4 | **Undo / redo and show history** | ⌘Z for patch, rig and programmer changes, plus timed autosave snapshots you can roll back to | S |
| ✅ 5 | **Tap tempo and beat sync** | Tap or detect BPM from the Mac's microphone and lock effects, chases and look-to-look stepping to the music | M |
| 6 | **Pixel mapping on the stage plan** | Play gradients, text or a video across LED bars and pars using where they actually hang on the plan | L |
| 7 | **Phone focus remote** | Open Lumen on your phone over the venue Wi-Fi, walk the stage, tap a light and focus it while looking at it | M |
| 8 | **Node discovery and RDM** | Find Art-Net nodes with ArtPoll, show which are online, and use RDM to discover fixtures, set DMX addresses and read lamp hours | L |
| 9 | **MVR / GDTF import and plan background** | Bring in a rig from Vectorworks, Capture or grandMA (MVR), use GDTF profiles, and drop a venue drawing or PDF under the plan | L |
| 10 | **Paperwork and asset tracking** | Patch sheets, channel hookup and instrument schedule as printable PDFs; serial numbers, lamp hours, service dates and "which kit is in which venue" | M |

Suggested order: 4 → 1 → 3 → 2 → 7, then the bigger integrations (8, 9, 6) and the rest.


## Pass 3 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Effects split into Dimmer, Colour and Pan / tilt | One of each can run on the same lights at once. Dimmer: pulse, chase, strobe, ramp, flicker. Colour: rainbow, two colour, colour chase. Pan/tilt: circle, figure 8, pan sweep, tilt nod, ballyhoo |
| ✅ | Spread, Groups 1–4, Wings 1–4, Direction | Groups move fixtures together in blocks; wings mirror the spread from the ends |
| ✅ | Tempo in the top bar | Beat light, type the BPM, ½ / ×2, TAP (or `T`), or follow the music from the microphone. Any effect can lock to ¼–16 beats |
| ✅ | Cue list (feature 1) | Cues page plus GO/BACK on Control; fade, delay and follow times; insert between cues; space bar GO |
| ✅ | Palettes (feature 3) | Colour, position and beam palettes in the programmer. Looks and cues remember the link, so updating a palette changes them |
| ✅ | Pyro & SFX | Own section in Patch, own Pyro screen: hold-to-arm master, per-device arm, hold or pulse FIRE, fire-all, atmosphere faders. Output-level interlock in the engine |
| ✅ | Keyboard shortcuts | Delete releases (or removes on Stage/Patch with a second press), F/H/O, arrows nudge, L/Q record, ⌘G group, `?` help |

## Pass 4 (done)

| | Change | Notes |
|---|---|---|
| ✅ | No automatic groups | Hanging lights on a bar only re-spaces them; groups are only made when you ask |
| ✅ | Controls that match the fixture | Library now keeps each channel's real ranges. Colour-wheel-only fixtures get their wheel's slots (with colours) instead of a mixing wheel; a Gobo & prism card lists gobos, rotation, shake and prism modes by name; shutter modes appear as buttons |
| ✅ | Audio & tempo in Settings | Input device, level meter with beat light, sensitivity, BPM range (half/double folding), lock BPM, listen on open |
| ✅ | Shows (timecode) | Shows → tracks (audio and/or video, stored in the browser), waveform, detected BPM and first beat, beat/bar/frame snap, lanes for cues, looks, effects-stop, blackout and pyro, drag to move, REC to capture GO/looks/blackout/pyro live, chase on jump, video preview and pop-out window, timecode display |

## Pass 5 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Control | Menu tucks away (☰ / Pin), Room light fader, simpler colour (8 swatches + LEE filters, no White fader) |
| ✅ | Colour wheels | Pick any colour on a little wheel and the colour wheel goes to its nearest slot |
| ✅ | Gobos & prism | Grouped per wheel (static / rotating, with rotation and shake), prism and frost apart; a small drawing per gobo |
| ✅ | Channel faders | Each shows its function, what the value means (slot name, degrees, %) and a strip of the fixture's ranges |
| ✅ | Cues | Show → acts → songs → cues; the timecode timeline moved into each song; GO goes song to song and can start the track; Running order view |
| ✅ | Tempo source | Auto / Mic / Track / Manual in the top bar, with what's driving it |
| ✅ | Live preview | Small live plan in the corner of every other screen |
| ✅ | Stage | Pointed apron (back and front width), FOH bars, angled bars (handle or field), curtains drawn on the plan and shown as drapes in 3D |
| ✅ | Pyro & SFX | Switch packs, wind machines, MagicFX and the haze/fog makers move into Pyro & SFX |
| ✅ | Groups | 3-column lists; fixtures already grouped are hidden from “Add fixtures” |
| ✅ | Looks | Low-res picture of each look |
| ✅ | Network | Live every second: frame rates, ping, errors, live DMX with fixture names |

## Pass 6 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Menu always visible | |
| ✅ | Cues → Shows | Show → acts → pieces (dance numbers) → cues |
| ✅ | Load from show on Control | Pick a piece, play it, drag along its bar; the lights snap to the timeline's cues |
| ✅ | Animated GO | Fade progress, delay / fade timers, follow countdown, pulsing when ready |
| ✅ | Cues save looks | Each recorded cue is also saved to Looks (and updated with it) |
| ✅ | Delete looks from Control | Hover a look button, press × |
| ✅ | Blackout fades | Out and back in over 2 s; pyro still disarms instantly |

## Pass 7 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Gobos as real plates | 53 gobo pictures from the Open Fixture Library; matched by the profile or by name, otherwise a drawn pattern per slot |
| ✅ | Simpler programmer | Intensity always on top, then attribute tabs (Colour, Gobo, Position, Beam, Effects, Channels) |
| ✅ | Video wall | Width, height, off the floor, hung from a bar; plays the loaded piece's video in sync |

## Pass 8 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Live REC cues | With REC on and the track playing, Record cue (Q) drops the cue onto the piece's timeline at that moment; live cues don't add looks |
| ✅ | Control layout | Programmer runs full height on the right; groups, stage, show bar and playback sit to its left |
| ✅ | 3D live preview | Corner preview is the 3D render (video wall included); flip to plan from its header |
| ✅ | Video wall controls | On Control: Video / Black and brightness |

## Pass 9 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Everything from the keyboard | ⌥1–⌥0 screens, ⌘, Settings, P / , / . / Home for the track on any screen, V video wall, [ ] programmer tabs, faders/pads/colour wheel/flash/pyro hold all keyboard-operable, visible focus rings |
| ✅ | Camera tracking & follow spots | MediaPipe person detection in the browser (model bundled), 4-corner calibration, stable person numbers, follow spots (share out / one person / group centre) driven in the output engine |

## Pass 10 (done)

| | Change | Notes |
|---|---|---|
| ✅ | Piece media slots | Song, back-wall video, rehearsal video |
| ✅ | Body tracking | MediaPipe pose (fine / fast models bundled): head, chest, hands, feet per person; skeleton overlay; heights from the body's proportions |
| ✅ | Rehearsal tracking | The piece's rehearsal video drives tracking in time with the song — play or scrub and the lights follow |
| ✅ | Crowd tracking | Each dancer found separately (tiled person detection zoomed to the dancers' size, rolling sweep + close looks at followed people, in a worker); own number and colour; matching by motion, size and colour; occlusion hold and re-ID; depth from size when feet are hidden; name / renumber / swap people |
| ✅ | Group tracking | Draw a box round people on the camera picture — it follows them across the stage; lights follow a group (shared across its people, or its middle) |
| ✅ | RTMO tracker | OpenMMLab RTMO-s / RTMO-t (Hugging Face, Apache-2.0) via ONNX Runtime Web 1.30 (MIT), WebGPU with processor fallback; every dancer's skeleton in one pass; RF-DETR tried and dropped (fewer people, no skeletons) |
| ✅ | Control-page cue recording | REC on the show bar, zoom to two seconds, click to add a cue, drag / frame-nudge markers |
| ✅ | Show backups | Automatic backup of the show and its media to showcontrol/backups via the bridge; auto-restore when the browser is empty; fixed port 3001 |
| ✅ | Formation-aware tracking | One-Euro smoothing of stage positions; rows / grid / diagonal / circle detection; hidden-feet dancers placed in the row behind |
| ✅ | Steadier tracking | Freeze on a paused video; damped detector disagreement; planted dancers; V / M / W / zig-zag formations; groups from formations; clothes memory for re-entry; masks |
| ✅ | Tracking on the timeline | Follow-spot assignments recorded as Tracking events (REC), replayed and chased on scrub; TRK lane on Control, Tracking lane on Shows |
| ✅ | Control floating windows; motor speeds | Draggable / resizable tracking camera and second stage view; realistic pan / tilt slew by fixture size |
| ✅ | One-tap follow on Control | Position → Follow → #person / Everyone / Group, pick the body part; or click a person on the stage. Dark lights come up to full |

## Pass 11 (done) — better tracking, floor space and smoothness

| | Change | Notes |
|---|---|---|
| ✅ | Cast size per piece | "Dancers in <piece>" — numbers are always 1…N; a newcomer gets the free number last seen nearest |
| ✅ | Floor-space tracking | Matching and smoothing in metres on the calibrated floor (α-β filter with speed), feet from the camera model when covered |
| ✅ | Better calibration | 4–9 points, least-squares fit, 1 m grid overlay, ±cm readout, camera height / distance worked out |
| ✅ | Rehearsal analysis | Whole video frame by frame, both-ways smoothing, gap filling, formation timeline; replayed exactly when the piece plays or scrubs |
| ✅ | Formation library | Rows, grid, staggered rows, wedge, line / diagonal, V, M / W, zig-zag, circle / arc, pairs / small groups; gaps in a formation hold hidden dancers ("ghost" numbers) |
| ✅ | Rehearsal as a guide live | Live camera numbers follow who stood where at this moment of the rehearsal; hidden dancers shown where they were |
| ✅ | RTMO-m "Best" | Accuracy Best / Fine / Fast (RTMO-m / -s / -t) |
| ✅ | Smooth characters | Every screen frame, a critically damped glide towards the tracker's reading ("Smooth" slider) |
| ✅ | Light glide and lead | Follow lights ease onto their dancer ("Light glide") and aim a little ahead of a moving one ("Light lead") to cover motor lag |
| ✅ | More frames a second | Two frames in flight to the worker; search areas chosen by who's moving, not a blind sweep |
| ✅ | Analysis improves each pass | "Improve" adds a pass at the moments in between the last one, matched to the same numbers and merged; "Keep improving" makes another pass in the background each time the piece's tracking is shown (up to 6) |
| ✅ | Timeline drawer on Control | Pull the piece's full timeline up over the stage, drag to size; ⌘-scroll zoom to the frame; drag / nudge events |
| ✅ | Lane on/off | Switch a lane (e.g. Tracking) off and its events don't play — nothing is deleted |

## Later

| | Feature | Notes |
|---|---|---|
| 🔜 | External timecode in | MIDI timecode through Web MIDI; LTC from an audio input |
| 🔜 | Timecode out | Send MTC so other systems follow Lumen |
| 🔜 | Media through the bridge | Keep show media in the project folder so shows move between Macs complete |
| 🔜 | Undo / redo | |
| 🔜 | MIDI controllers | Faders and buttons mapped to group masters, looks, GO |
