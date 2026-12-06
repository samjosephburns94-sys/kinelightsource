/** Real screenshots of Kinelight (made from the app itself with a real show loaded). Generated — sizes match the files. */
export type Shot = { src: string; w: number; h: number; alt: string };

export const SHOTS = {
  "control": {
    "src": "/screens/control.webp",
    "w": 2000,
    "h": 1250,
    "alt": "Kinelight's Control screen: group tiles, the stage plan, faders, GO and the cue stack"
  },
  "control3d": {
    "src": "/screens/control-3d.webp",
    "w": 2000,
    "h": 1250,
    "alt": "The 3D view on the Control screen, with the beams on stage"
  },
  "busk": {
    "src": "/screens/busk.webp",
    "w": 2000,
    "h": 1250,
    "alt": "The Busk page: groups, colour, tempo, layered effects, looks with washes and gobos, positions and beam"
  },
  "buskWindows": {
    "src": "/screens/busk-addwin.webp",
    "w": 2000,
    "h": 1250,
    "alt": "Busk's Add a window menu: effects, looks, groups, lights, stage, colour, positions, beam, tempo, masters"
  },
  "shows": {
    "src": "/screens/shows.webp",
    "w": 2000,
    "h": 1250,
    "alt": "The Shows page: acts and pieces, each with its song, back-wall video and rehearsal video, and the cue list"
  },
  "stage": {
    "src": "/screens/stage.webp",
    "w": 2000,
    "h": 1250,
    "alt": "The Stage page: the venue, trusses and bars, the video wall and every fixture on the plan"
  },
  "patch": {
    "src": "/screens/patch.webp",
    "w": 2000,
    "h": 1250,
    "alt": "The Fixtures page: quick patch, universes and the node each one goes to"
  },
  "looks": {
    "src": "/screens/looks.webp",
    "w": 2000,
    "h": 1250,
    "alt": "Saved looks with their thumbnails, ready to fire"
  },
  "pyro": {
    "src": "/screens/pyro.webp",
    "w": 2000,
    "h": 1250,
    "alt": "Pyro & Special Effects: arm, then fire; special effects run on a level"
  },
  "output": {
    "src": "/screens/output.webp",
    "w": 2000,
    "h": 1250,
    "alt": "Output: Art-Net and sACN nodes and the universes each one gets"
  },
  "network": {
    "src": "/screens/network.webp",
    "w": 2000,
    "h": 1250,
    "alt": "The Network monitor: frames, packets, nodes, ping, OSC, the phone remote and backups, live"
  },
  "ipadControl": {
    "src": "/screens/ipad-control.webp",
    "w": 1800,
    "h": 1251,
    "alt": "The iPad remote, Control view: the timeline, GO, faders and looks"
  },
  "ipadBusk": {
    "src": "/screens/ipad-busk.webp",
    "w": 1800,
    "h": 1251,
    "alt": "The iPad remote, Busk view"
  },
  "ipadStage": {
    "src": "/screens/ipad-stage.webp",
    "w": 1800,
    "h": 1251,
    "alt": "The iPad remote, Stage view: pick lights on the plan and point them"
  },
  "phoneRun": {
    "src": "/screens/phone-run.webp",
    "w": 760,
    "h": 1276,
    "alt": "The phone remote: GO, Back, Blackout and the master"
  },
  "phoneFocus": {
    "src": "/screens/phone-focus.webp",
    "w": 760,
    "h": 1276,
    "alt": "The phone remote, Focus: tap lights on the stage grid, then Aim and tap the floor"
  },
  "phoneFaders": {
    "src": "/screens/phone-faders.webp",
    "w": 760,
    "h": 1276,
    "alt": "The phone remote, Faders: every group master"
  },
  "screenStage": {
    "src": "/screens/screen-stage.webp",
    "w": 2000,
    "h": 1188,
    "alt": "A second screen showing the stage, following the main window live"
  },
  "screenCues": {
    "src": "/screens/screen-cues.webp",
    "w": 1600,
    "h": 1312,
    "alt": "A second screen showing the cue list, for the stage manager"
  },
  "account": {
    "src": "/screens/signin-gate.webp",
    "w": 1540,
    "h": 1130,
    "alt": "Kinelight waiting, faded, for you to sign in: choose Main Mac or Backup Mac, then sign in on kinelight.brnzy.co.uk"
  },
  "outputs": {
    "src": "/screens/outputs-card.webp",
    "w": 1600,
    "h": 1910,
    "alt": "Screens & video output: put the back-wall video on a display, fit or fill it, fade it to black, pick the sound output"
  }
} satisfies Record<string, Shot>;

export type ShotKey = keyof typeof SHOTS;
