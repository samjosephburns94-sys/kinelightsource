# Kinelight — show control

Patch fixtures, lay out the rig on a three.js stage, and run the show from one simple Control screen.
Output goes over Art-Net or sACN through a small bridge that runs on this Mac.

**What's new in 0.5.0** — a sound mixer with feeds for FOH and the foyer (apps and microphones included), one row per GO
in the running order, layered video effects, House / Spotify / Sound / MIDI lanes on the timeline with Edit rows, and a
tidier layout. See [CHANGELOG.md](CHANGELOG.md).

## Run it

```bash
npm install          # first time, and after pulling changes (adds three.js and the people detector)
npm run bridge       # terminal 1 — sends DMX to the network (port 8787)
npm run dev          # terminal 2 — open the address it prints
```

The app works without the bridge (you can patch and program), but nothing reaches the lights until the
bridge is running. The top-right pill turns green when output is flowing.

## The screens

| Screen | What it's for |
|---|---|
| **Control** | Tap a group (or lights on the stage), then set intensity, colour, position, beam and effects on the right. Group master faders, Grand Master, GO (with fade progress and follow countdowns), looks (hover × to delete) and Blackout (fades out over 2 s) along the bottom. **Load from show** loads a piece's track; drag along the bar and the lights follow its timeline cues. Pull up the **Timeline** tab (bottom right of the stage) for the piece's full timeline over the stage — drag it taller, ⌘-scroll to zoom to the frame, drag events, and switch lanes on or off (an off lane doesn't play). *Room light* darkens the stage view so only the beams show. |
| **Programmer (Control, right)** | Intensity is always at the top; below it one tab at a time — Colour, Gobo, Position, Beam, Effects, Channels — only the ones the selected lights have. Gobos show as round plates: the Open Fixture Library's picture where the fixture has one (or a library gobo with the same name), otherwise a drawn pattern. |
| **Shows** | Show → acts → pieces (each dance number or song) → cues. Each piece has three media slots: **Song**, **Back-wall video** (plays on the video wall) and **Rehearsal video** (for setting up tracking). Each piece has its own cue list and can carry its track (audio or video) with a timecode timeline. GO runs straight through, piece to piece. Recording a cue also saves it as a look. |
| **Backups** | Every change to the show is also saved to `backups/` in the showcontrol folder (latest + a dated copy every 10 minutes), songs and videos too. If the browser opens with an empty show (new address or browser), Kinelight restores it from there automatically; Settings → Restore latest backup does it by hand. Kinelight always runs at http://localhost:3001. |
| **Control show bar** | Load a piece and scrub its track — the lights follow the cues. **REC** (or R): click the bar to add a cue right there from the lights as they are (numbered by where it sits in time, not saved as a look). Zoom with + / − or ⌘-scroll / pinch down to two seconds across; drag a cue's marker to move it, or select it and nudge a frame with ← → (⇧ ten). Enter adds a cue at the playhead; Delete takes the selected one off the timeline. Under the cues, the **TRK** lane shows which lights follow whom: with REC on, putting lights on someone (or clicking the lane) records it there, and it replays with the piece. **Camera** and **3D view** open floating windows you can drag anywhere and resize. In the stage views, moving heads pan and tilt at their motors' real speed (quicker for small, light fixtures; set per fixture on Stage). |
| **Stage** | The rig editor. Drag lights from "Not on stage" onto the plan, drag them along bars, add stage or FOH bars and angle them (drag the round handle), draw curtains, add a **video wall** (width, height, height off the floor, hung from a bar or standing) that plays the loaded piece's video in 3D, set the apron (back and front width), exact positions, pan/tilt ranges and inverts. Plan (magic sheet) or 3D. |
| **Patch** | Universes, addresses, fixture numbers. Type `6 x rgbw par` or `4 mac aura @ 2.101` in Quick patch. Select rows to re-address, renumber, move universe or group in bulk. |
| **Library** | 650+ profiles from the Open Fixture Library with exact channel orders. **Create profile** to type your own (paste the channel list from the manual). |
| **Groups** | Build and order groups; one-click quick groups (all movers, per truss, odd/even…). Fixtures already in a group are hidden from “Add fixtures” unless you ask for them. |
| **Looks** | Recorded states with fade times and a small picture of each. Fire from Control. |
| **Pyro** | Flame, confetti, CO₂, spark, switch packs, haze and fog. |
| **Tracking** | A camera high at the front (or a piece's rehearsal video, which plays in time with the piece). Kinelight finds **every person separately** with **RTMO** (OpenMMLab's crowd pose model, Apache-2.0, from Hugging Face — one pass gives everyone's box and full skeleton; runs on the Mac's graphics card through ONNX Runtime Web, falling back to the processor). The older MediaPipe tracker is still there as **Classic** ; the stage is searched in areas zoomed to the dancers' size, so a crowd of 30–40 comes out as 30–40 people — and gives each their own number and colour. Bodies (head, chest, hands, feet) are read from a crop round each person. Numbers stick: matching uses where people are heading, their size and their colours; someone hidden behind another dancer is held, and anyone whose feet are hidden is placed by how tall they look. A paused video holds everyone exactly still. Kinelight remembers what each person is wearing, so someone who goes off and comes back gets their number back. **Mask** out areas of the picture (video wall, audience) and nobody is tracked there. Click a person to name them or fix their number (two mixed up? give one the other's number and they swap). **Draw group** and drag a box round people: the box follows them across the stage. Calibrate by clicking the four stage corners (then only people on stage are tracked). Positions come from the feet; a dancer standing on their spot is **planted** (held still while they dance on it) and only followed when they step away; everything is smoothed on stage (steady while standing, quick when running). Dancers in a **formation** — rows, a grid, a diagonal line, a **V**, an **M / W**, a zig-zag, a circle or arc — (one click turns its rows or arms into groups) are spotted automatically (shown on the stage map) and pulled onto it by the **Formation** slider; anyone whose feet are hidden goes in the row behind the dancer in front of them. To light someone: on Control select moving heads → Position → Follow → a person's number, a group, Everyone or Middle (or click them on the stage), and choose Body / Head / a hand / Feet. Set **Dancers in <piece>** and numbers stay 1…N. **Smooth** sets how softly characters glide; **Light glide** and **Light lead** set how gently the follow lights move and how far ahead of a moving dancer they aim. **Accuracy**: Best (RTMO-m), Fine (RTMO-s) or Fast (RTMO-t). **Analyse video** goes through a piece's rehearsal video frame by frame and saves exact tracking with the piece; **Improve** (or **Keep improving**, in the background each time it's shown) adds a finer pass each time. Hidden dancers are shown faintly in their place in the formation. All in the browser, in a background worker, no internet needed. |
| **Running order (Shows)** | The whole show in order: pieces, house lights, audio, video, Spotify, fades, mixer levels, waits, timers and breaks. Steps that go together share one row under one GO number, each a small card in plain words. **Show mode** has no edit controls; **Edit mode** opens a step in a panel on the right (when it starts: With GO, After a wait, When it ends or Own GO). The GO panel and a jump bar (Now, Pre-show, acts, pieces, Interval, Post-show) stay pinned at the top. |
| **Timeline lanes** | Cues, Sound (fade the piece's own sound), Spotify, House lights, Video map, Video wall, Effects, Blackout, Tracking, MIDI (record your controller's moves) and Pyro & SFX. **Edit rows** hides and reorders rows for every piece. |
| **Sound mixer** | Feeds for each place sound goes (FOH, foyer, a second room), each on its own output and channels with a master and mute. Faders in every feed for the show, apps (Spotify…) and microphones or line inputs; M mutes a source everywhere. Every fader and mute can go on MIDI. Needs the Mac app and macOS 14.2+. |
| **Media › Effects** | Layered video effects on any video — black & white, colour over the top, contrast, old film, dark edges, mirror and more — for the file, or just for one piece. Shown live on the screen output, the 3D wall, the previews and in Video mapping. |
| **MIDI** | Map any control step by step (section → kind → which one), take over lights by their real channels, move pads and Stream Deck keys by dragging. Stream Deck and OSC fold away when not in use. |
| **Network** | Live: frames per second to the bridge and onto the network, ping, errors, and every DMX channel (hover for its fixture). |
| **Settings** | Sections that open and close: Appearance (zoom, colours), Sound, Video, Phone remote, Default fades, Controllers & output, Show. Dark only. |

Every screen except Control and Stage has a small live view of the stage in the top-right corner.

## Shortcuts

Press `?` in the app for the full list. Every screen is reachable with ⌥1–⌥0 (⌘, for Settings), and every button, fader and pad works from the keyboard (Tab to move, Enter/Space to press, arrows to adjust).

| Key | Does |
|---|---|
| `Space` or `G` / `⇧ Space` | GO / BACK in the cue list |
| `P` | Play / pause the song's track (Cues) |
| `B` | Blackout, fading over 2 s (also disarms pyro at once) |
| `T` | Tap tempo |
| `1–9` | Select group (`⇧` adds) · `⌘A` everything on stage · `Esc` clear |
| `F` / `H` / `O` | Selection to full / half / out |
| arrow keys | Nudge pan/tilt of selected movers (`⇧` bigger steps) |
| `Delete` | Release the selection (Control) · `⇧ Delete` releases everything |
| `Delete` twice | Take off stage (Stage) · delete from the show (Patch) |
| `L` / `Q` | Record a look / a cue |
| `⌘G` | Group from selection · `⌘K` command palette |

## Pyro & SFX

Flame, confetti, CO₂, cold spark, switch / relay packs, wind machines, haze and fog devices — and everything from MagicFX,
Showven, Explo, Galaxis, Look Solutions, MDG, Hazebase, Smoke Factory, Ultratec and Antari — are detected and listed
in their own section of the Patch screen, where you set the fire channel, safety channel and hold/pulse firing. On the
**Pyro** screen: hold to arm the system (auto-disarms after 10 minutes; Blackout disarms), arm each device, then hold
FIRE. Firing devices output nothing unless both are armed, and looks, cues, effects and faders can never trigger them.
Kinelight is not a certified pyrotechnic firing system — always use the devices' own interlocks and a licensed operator.

## Shows: acts, pieces and timecode

On **Shows**, a show is split into acts and each act into songs. Press **+** on an act for an empty song, or **⇪** to import
a track (MP3/WAV/AAC, or a video with sound) as a new song in that act. Record cues into the selected song; cues that
aren't in a song run first. **Running order** lists every cue grouped by act and song.

A song with a track gets a timeline: Kinelight draws the waveform and estimates the BPM and first beat. Put cues, looks,
blackouts, effect stops and pyro on the lanes (pick an item and press +, or double-click a lane), drag them into place, or
turn on **REC** and play the track while you press GO, fire looks, B or pyro. With *Play with first cue* ticked, GO-ing into
the song's first cue starts its track. Jumping around the timeline restores the lighting state (never pyro). Media lives
in this browser's storage; downloaded show files contain the cues and timelines but not the media.

## Audio & tempo

The picker by the BPM in the top bar chooses where the tempo comes from: **Auto** (the playing track sets it; with no track
playing, the microphone does), **Mic**, **Track** or **Manual** (tap / type only). The tag next to it shows what is setting
it right now. Settings → Audio & tempo picks the input (built-in mic, interface or desk feed), shows the level and sets the
detection sensitivity and BPM range.

## Stage coordinates

Metres. *Across*: 0 is centre, positive is stage left (right side of the plan). *Depth*: measured upstage from the
stage edge; negative is over the audience (FOH). *Height*: above the deck. Movers hang pointing down; "Floor /
standing" fixtures point up. If a real moving head goes the wrong way when you use "Point at", tick
**Invert pan** or **Invert tilt** for it on the Stage screen.

## Under the hood

- `app/page.tsx` — app shell, state, persistence, shortcuts
- `app/_lumen/engine.ts` — output engine: programmer → effects → group masters → grand master/blackout → universes
- `app/_lumen/StageView.tsx` — three.js plan and 3D views, dragging, selection, beams
- `app/_lumen/geometry.ts` — pan/tilt ⇄ direction maths used by the visualiser and "Point at"
- `app/_lumen/roles.ts` — works out what each channel does (dimmer, red, pan fine…)
- `server/local-bridge.mjs` — Art-Net/sACN sender (`POST /frame` takes whole universes)
- `server/ofl-index.mjs` — rebuilds `public/fixture-index.json` from Open Fixture Library

Your show saves automatically in the browser (`lumen-show-v2`). Shows from the previous version are migrated
on first load and the old data is left untouched. See `PLAN.md` for the roadmap.
