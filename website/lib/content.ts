import type { ShotKey } from "@/lib/shots";
import { money, planInfo } from "@/lib/plans";

/** Words for the public pages, in one place so the home page, /features and /faq never disagree. Every claim matches the app. */


export type FeatureGroup = { id: string; kicker: string; title: string; lead: string; points: string[]; shots: ShotKey[] };

export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: "control", kicker: "Control", title: "Every light on one screen",
    lead: "Group tiles along the top, your stage plan in the middle, faders, GO and the cue stack along the bottom. Switch the plan to 3D or a camera, and keep one big Blackout in reach.",
    points: ["Tap groups to take them, double-tap for just that one", "Plan, 3D, camera, or stage and camera side by side", "Faders with flash, GO and Back with live and next", "Looks, smoke & FX and Blackout always one tap away"],
    shots: ["control", "control3d"],
  },
  {
    id: "busk", kicker: "Busk", title: "A busk page you build yourself",
    lead: "Windows for groups, colour, tempo, effects, looks, positions and beam — add the ones you want, put them where you like, pin and lock them. Effects stack in layers, and whatever you busk can be recorded straight into the song.",
    points: ["Pulse, breathe, chase, strobe, rainbow, colour chase, circle, figure 8, ballyhoo and zoom", "Masters for the size, speed and level of every effect", "A busk fader with 2 s and 5 s fades", "“Touching takes those lights” — grab any light mid-cue"],
    shots: ["busk", "buskWindows"],
  },
  {
    id: "shows", kicker: "Shows", title: "Acts, pieces and cues on the music",
    lead: "Build the night as acts and pieces. Each piece carries its song, its back-wall video and its rehearsal video, and its cues sit on the music at the piece’s tempo. GO runs it, the same every time.",
    points: ["Record cues as the track plays", "Print the cue sheet, go to any cue", "A pre-show check before the doors open", "Clear every cue in one go when you start again"],
    shots: ["shows"],
  },
  {
    id: "stage", kicker: "Stage & 3D", title: "Build the venue, then see it in 3D",
    lead: "Set the stage, hang trusses and bars, place the video wall and drop your fixtures on. Watch the beams in 3D before you’re in the room, and save the stage as a venue for next time.",
    points: ["Width, depth, apron and wings in metres", "Trusses and bars with their trim heights", "The video wall where it really hangs", "Positions like upstage left and centre, split across the rig"],
    shots: ["stage", "control3d"],
  },
  {
    id: "looks", kicker: "Looks & gobos", title: "Looks in your own words",
    lead: "Describe a look — “moody blue ballad” — and Kinelight builds it. Choose Washes and Gobos and the wash lights take the colour while the spots take gobos, movement and effects. Every look keeps a thumbnail and fades in over its own time.",
    points: ["Generate looks, with or without AI", "Washes and gobos used for what each does best", "Quick looks: breathe, wave, chase, rainbow roll, fire, ocean", "Fire from Control, update in a tap"],
    shots: ["looks", "busk"],
  },
  {
    id: "pyro", kicker: "Pyro & SFX", title: "Armed, then fired",
    lead: "Switch packs, launchers, flame, CO2 jets and cold spark: arm the system, then fire. Smoke machines, hazers, fans and bubbles run on a level, and stay on through Blackout so the room stays hazy.",
    points: ["Hold to arm, hold to fire", "Pyro and effects cued on the music", "Haze and fans ignore the Grand Master and Blackout", "Use each device’s own interlock and a licensed operator"],
    shots: ["pyro"],
  },
  {
    id: "remote", kicker: "iPad & phone", title: "Your show in your hand",
    lead: "Open the remote on any iPad or phone on the same network. The iPad gets Control, Busk and Stage; the phone gets Run, Faders, Cues, Focus and Looks. See the grid, pick one light or drag a box round ten, then Aim and tap where they should land.",
    points: ["Select single or multiple fixtures on the stage grid", "Aim, then tap the floor to point them", "GO, Back, Blackout, faders and looks", "PIN protected, black for dark rooms"],
    shots: ["ipadStage", "phoneFocus", "ipadControl", "phoneRun"],
  },
  {
    id: "network", kicker: "Art-Net & sACN", title: "Networking, built in",
    lead: "Send to as many nodes as you need, each Art-Net or sACN, to one address or broadcast. Drag a universe onto a node, let Find nodes ask the network, and watch every packet, universe and ping live in the monitor.",
    points: ["Art-Net and sACN: unicast, broadcast or multicast", "Find nodes on the network", "Flags another console sending the same universe", "Live monitor: frames, packets, ping, OSC, MIDI, the remote and backups"],
    shots: ["output", "network"],
  },
  {
    id: "screens", kicker: "Screens & video", title: "Second screens and the video wall",
    lead: "Put the stage or the cue list on another monitor or a TV in the wings — it follows the main window live. Send the back-wall video to an extra display, fit or fill it, fade it to black, and choose where the sound goes.",
    points: ["Stage view or cue list on any extra screen", "Move the video to a display, start and stop it", "Fit, fill, full screen or match the video’s shape", "Fade to black while the video keeps running"],
    shots: ["screenStage", "outputs", "screenCues"],
  },
  {
    id: "devices", kicker: "Devices", title: "Made for the kit around a show",
    lead: "Kinelight is tuned for the hardware you already reach for: the APC mini mk2 that comes in the box, any MIDI controller, a Stream Deck, an iPad or an iPhone, and every extra screen you plug in.",
    points: [
      "APC mini mk2: works the moment it’s plugged in — groups, cues, looks and colours on lit pads, GO and Blackout down the side, faders for groups and the grand master",
      "Any MIDI controller: press Learn and move a fader or button — groups, the master, any part of a light, effects, pyro or GO",
      "Stream Deck: give a key one of Kinelight’s shortcuts (Space for GO, B for Blackout), or send OSC like /kinelight/go, /kinelight/look/3 and /kinelight/cue/12",
      "OSC in and out, for QLab, TouchOSC and the rest of your show control",
      "iPad and iPhone as remotes, and second screens for the stage and the cue list (Kinelight Pro)",
    ],
    shots: ["control", "ipadControl"],
  },
  {
    id: "patch", kicker: "Fixtures & library", title: "670 profiles, exact channel orders",
    lead: "Type what you have and where it lives — “6 x rgbw par” — and Kinelight works out the addresses. Pick from the library, refresh it from the Open Fixture Library, import Avolites or JSON, or build your own.",
    points: ["Quick patch by typing", "Import a fixture list from the venue", "Universes and nodes laid out for you", "No address conflicts, or you’ll know"],
    shots: ["patch"],
  },
];

export const EXTRA_FEATURES = [
  { t: "Camera tracking", b: "A camera at front of house — or a piece’s rehearsal video — and Kinelight numbers each dancer so lights can follow a person or a group." },
  { t: "Works offline", b: "Your licence lives on your Mac. It checks in at least every 15 days; in between, no internet needed." },
  { t: "Backups, always", b: "Every change is saved as you go, with a copy in your Google Drive, Dropbox or iCloud folder if you like." },
  { t: "Mac only, for now", b: "Kinelight runs on a Mac with Apple silicon and macOS 12 or later. Download it from your account once you’ve subscribed." },
];

export type Faq = { q: string; a: string };
export type FaqGroup = { title: string; items: Faq[] };

export const FAQ: FaqGroup[] = [
  {
    title: "The basics",
    items: [
      { q: "What is Kinelight?", a: "Kinelight is show control software for the Mac, built for dance and live shows. You patch your lights, build the stage, make looks and effects, busk live and run cues on the music — with pyro, haze, a video wall and an iPad or phone remote in the same show." },
      { q: "What do I need to run it?", a: "A Mac with Apple silicon (M1 or later) on macOS 12 Monterey or later, your lights, and an Art-Net or sACN node (or a DMX interface that speaks either). Kinelight is Mac only for now. With Kinelight Pro, an iPad or phone on the same network becomes a remote and any extra monitor or TV can be a second screen." },
      { q: "Which lights does it work with?", a: "Any DMX fixture. The library has 670 profiles with exact channel orders; you can refresh it from the Open Fixture Library, import Avolites or JSON profiles, or build your own. Imported a patch with blank channels? Fix layouts swaps the right profile in." },
      { q: "Does it need the internet during a show?", a: "No. Your licence is kept on your Mac. Your main and backup Macs only need to check in at least every 15 days, and Kinelight never stops the light output in the middle of a show." },
      { q: "What’s a main Mac and a backup Mac?", a: "Your main Mac runs the show. Your backup Mac is ready to take over if the main one has a problem — it can run the show too — and it’s handy for editing shows away from the venue. Each subscription includes one of each. When Kinelight signs in, you choose which one it is, and you can swap them any time in the app or on your account page." },
    ],
  },
  {
    title: "Lighting & networking",
    items: [
      { q: "Art-Net or sACN?", a: "Both. Add as many nodes as you need, each Art-Net or sACN, sent to one address or broadcast, and drag universes onto them. Find nodes asks the network what’s there, and Kinelight flags another console sending the same universe — the usual reason lights flash." },
      { q: "How do gobos work in Kinelight?", a: "Kinelight reads each fixture’s gobo wheel from its profile. Choose Gobos when you make a look and your spots get gobos, movement and effects while your washes take the colour — you never need to remember which slot is which." },
      { q: "Can I busk a show live?", a: "Yes. The busk page is built from windows — groups, colour, tempo, effects, looks, positions and beam — with masters for the size, speed and level of every effect and a busk fader with 2 s and 5 s fades. Anything you busk can be recorded as a cue in the song." },
      { q: "Can I program cues to music?", a: "Yes. Each piece holds its song, and you record cues as it plays. Cues sit on a timeline at the piece’s tempo, and GO runs the show piece to piece." },
      { q: "Can I control it from my phone or iPad?", a: "Yes. Open the remote on any iPad or phone on the same network. The iPad gets Control, Busk and Stage; the phone gets Run, Faders, Cues, Focus and Looks. Pick lights on the stage grid, then Aim and tap where they should point." },
      { q: "Can I use a second screen or a video wall?", a: "Yes. Open the stage or the cue list on any extra monitor or TV and it follows the main window live. The back-wall video can go to its own display — fit, fill or full screen — and fade to black while it keeps running." },
    ],
  },
  {
    title: "Pyro & effects",
    items: [
      { q: "Can Kinelight fire pyro?", a: "Kinelight triggers pyro through switch packs and DMX: you arm the system, arm each device, then fire — by hand or from the pyro lane on the timeline. Looks, cues and effects never fire it. Kinelight isn’t a certified pyrotechnic firing system — use each device’s own hardware interlock and a licensed operator, and keep the area clear." },
      { q: "What about haze, smoke, CO2 and confetti?", a: "Smoke machines, hazers, fans and bubbles run on a level and ignore the Grand Master and Blackout, so the room stays hazy. CO2, confetti and flame units are armed and fired like pyro, and can be cued on the music." },
    ],
  },
  {
    title: "Subscription & account",
    items: [
      { q: "How much does it cost?", get a() { return `Two plans. Kinelight is ${money(planInfo("kinelight")!.price)} a month: control and patching — the Control page, groups, looks, stage and 3D, 670 fixture profiles, one Art-Net or sACN output and MIDI controllers. Kinelight Pro is ${money(planInfo("kinelight-pro")!.price)} a month and adds busk, shows and the timeline, pyro & SFX, the iPad & phone remote, second screens and the video wall, the full Art-Net & sACN network with the monitor and OSC, camera tracking and AI looks. Both include a main Mac and a backup Mac.`; } },
      { q: "Can I cancel?", a: "Whenever you like. Your show files live on your Mac, so they’re always yours. When a subscription ends, the paid features switch off the next time that Mac checks in — never in the middle of a show." },
      { q: "Can I change plan?", a: "Yes, whenever you like, from your Subscriptions page. Move up to Kinelight Pro and the extras unlock on your Macs within half a minute; move down and they lock again at the next check-in — never in the middle of the lights." },
      { q: "What happens after I pay?", a: "You come straight back to your Subscriptions page, where your activation code is waiting — already live on your account, so you don’t need to type it anywhere. Open Kinelight, go to Settings → Account and sign in. Your renewal date and receipts are on the same page." },
      { q: "I have an activation code. What do I do?", a: "Go to Activate, make your account (or sign in), and type in the code — it looks like KL-7Q4M-X2PD-9HRT. Then open Kinelight and sign in from Settings → Account." },
      { q: "How do I sign in on my Mac?", a: "Open Kinelight — until it’s signed in, the app is faded with a sign-in box on top. Press Sign in, sign in on this website in your browser, choose whether it’s your main or backup Mac, and it’s linked straight away. After that it works offline." },
      { q: "Can I use more than one Mac?", a: "Each subscription covers a main Mac and a backup Mac, and you can swap them in the app or on your account page. Need more for a tour or a venue? Get in touch through Request a feature." },
      { q: "What does the website know about me?", a: "Your account, your subscription, and the names of the Macs you’ve linked, with when each one last checked in. Your shows, patches and media never leave your Mac." },
    ],
  },
];
