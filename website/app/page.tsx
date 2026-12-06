import Link from "next/link";
import { HeroStage } from "@/components/hero-stage";
import { ShotTabs } from "@/components/shot-tabs";
import { FeatureVisual, ShotOf } from "@/components/feature-visual";
import { CardShot, DisplayShot, IpadShot, MacShot, PhoneShot } from "@/components/shots";
import { FaqList, GoboGallery, SparkFountain } from "@/components/mocks";
import { EXTRA_FEATURES, FAQ } from "@/lib/content";
import { PlanPicker } from "@/components/plans";
import { cheapest, money } from "@/lib/plans";
import { SHOTS } from "@/lib/shots";
import { applyLivePrices } from "@/lib/prices";

const STRIP = ["Art-Net & sACN", "670 fixture profiles", "Stage & 3D", "Washes + gobos", "Busk windows", "Cues on the music", "Pyro & SFX", "iPad & phone remote", "Second screens", "Back-wall video", "Camera tracking", "Works offline"];

const TOUR = [
  { label: "Control", title: "Kinelight — Control", shot: SHOTS.control, caption: "Group tiles, the stage plan, faders, GO and the cue stack — the whole show on one screen." },
  { label: "Busk", title: "Kinelight — Busk", shot: SHOTS.busk, caption: "Windows for groups, colour, tempo, effects, looks, positions and beam. Effects stack in layers." },
  { label: "Shows", title: "Kinelight — Shows", shot: SHOTS.shows, caption: "Acts and pieces, each with its song, back-wall video and rehearsal video, and the cues on the music." },
  { label: "Stage", title: "Kinelight — Stage", shot: SHOTS.stage, caption: "The venue: stage size, trusses and bars, the video wall and every fixture where it hangs." },
  { label: "3D", title: "Kinelight — Control · 3D", shot: SHOTS.control3d, caption: "The same stage in 3D, beams and all, before you’re in the room." },
  { label: "Pyro & SFX", title: "Kinelight — Pyro & SFX", shot: SHOTS.pyro, caption: "Arm the system, then fire. Haze, smoke and fans run on a level." },
  { label: "Fixtures", title: "Kinelight — Fixtures", shot: SHOTS.patch, caption: "Type what you have and where it lives; Kinelight lays out the universes and nodes." },
];

export default async function Home() {
  await applyLivePrices(); // prices can be changed in Admin
  const faqs = FAQ.flatMap((g) => g.items).filter((f) => ["What is Kinelight?", "What do I need to run it?", "Art-Net or sACN?", "Can I control it from my phone or iPad?", "Can I use a second screen or a video wall?", "How much does it cost?"].includes(f.q));
  return (
    <>
      <HeroStage>
        <p className="eyebrow"><span className="eyebrow-dot" />Show control for dance &amp; live shows</p>
        <h1 className="hero-title">Light the dance.<br /><span>Fire the drop.</span></h1>
        <p className="hero-lead">Kinelight runs your lights, gobos, pyro and video from one Mac — busk it live or put every cue on the music — with the show in your hand on an iPad or phone.</p>
        <div className="hero-cta">
          <Link href="/pricing" className="btn btn-primary btn-lg">Plans from {money(cheapest.price)}/month</Link>
          <a href="#tour" className="btn btn-lg btn-glass">See the app</a>
        </div>
      </HeroStage>

      <section className="hero-shot" aria-label="Kinelight’s Control screen">
        <div className="wrap"><MacShot shot={SHOTS.control} title="Kinelight — Control · Haymarket Addict" eager className="glow" /></div>
      </section>

      <div className="strip" aria-label="What’s inside">
        <div className="strip-track">{[...STRIP, ...STRIP].map((s, i) => <span key={i} aria-hidden={i >= STRIP.length}>{s}</span>)}</div>
      </div>

      <section className="section" id="tour">
        <div className="wrap">
          <header className="sec-head reveal">
            <p className="kicker">This is Kinelight</p>
            <h2>Real screens, from a real show.</h2>
            <p>No mock-ups: every screen on this site is Kinelight itself, running a real show — a full rig, two acts, cues on the music and a pyro switch pack. Have a look round.</p>
          </header>
          <ShotTabs tabs={TOUR} />
        </div>
      </section>

      <section className="section section-split" id="busk">
        <div className="wrap split">
          <div className="reveal">
            <p className="kicker">Busk</p>
            <h2>A busk page you build yourself.</h2>
            <p className="lead">Add the windows you want — groups, colour, tempo, effects, looks, positions, beam, masters — put them where you like, then pin and lock them. Pick lights, tap an effect, and it layers on. Press Record cue and what you just busked lands in the song.</p>
            <ul className="ticks">
              <li>Pulse, breathe, chase, strobe, rainbow, colour chase, circle, figure 8, ballyhoo, zoom</li>
              <li>Masters for size, speed and level of every effect</li>
              <li>A busk fader with 2&nbsp;s and 5&nbsp;s fades</li>
              <li>“Touching takes those lights” — grab any light mid-cue</li>
            </ul>
          </div>
          <div className="reveal"><FeatureVisual shots={["busk", "buskWindows"]} /></div>
        </div>
      </section>

      <section className="section" id="remote">
        <div className="wrap">
          <header className="sec-head reveal">
            <p className="kicker">iPad &amp; phone</p>
            <h2>Walk the stage. Point the light.</h2>
            <p>Open the remote on any iPad or phone on the same network. See the stage grid, tap one light or drag a box round ten, press <b>Aim</b> and tap the floor where they should land. The iPad gets Control, Busk and Stage; the phone gets Run, Faders, Cues, Focus and Looks.</p>
          </header>
          <div className="devices reveal">
            <IpadShot shot={SHOTS.ipadStage} className="dev-ipad" />
            <PhoneShot shot={SHOTS.phoneFocus} className="dev-phone" />
          </div>
          <div className="device-row reveal">
            <figure><IpadShot shot={SHOTS.ipadControl} /><figcaption>iPad · Control — timeline, GO, faders</figcaption></figure>
            <figure><IpadShot shot={SHOTS.ipadBusk} /><figcaption>iPad · Busk — the busk page, mirrored</figcaption></figure>
            <figure className="row-phones"><PhoneShot shot={SHOTS.phoneRun} /><PhoneShot shot={SHOTS.phoneFaders} /><figcaption>Phone · Run and Faders</figcaption></figure>
          </div>
        </div>
      </section>

      <section className="section section-split" id="network">
        <div className="wrap split flip">
          <div className="reveal">
            <p className="kicker">Art-Net &amp; sACN</p>
            <h2>Networking, built in.</h2>
            <p className="lead">Send to as many nodes as you need, each Art-Net or sACN, to one address or broadcast. Drag a universe onto a node, let <b>Find nodes</b> ask the network, and watch every packet, universe and ping live in the Network monitor.</p>
            <ul className="ticks">
              <li>Art-Net and sACN: unicast, broadcast or multicast</li>
              <li>Flags another console sending the same universe</li>
              <li>Pre-show check before the doors open</li>
              <li>OSC in and out, MIDI, the phone remote and backups — all on one monitor</li>
            </ul>
          </div>
          <div className="reveal"><FeatureVisual shots={["output", "network"]} /></div>
        </div>
      </section>

      <section className="section" id="screens">
        <div className="wrap">
          <header className="sec-head reveal">
            <p className="kicker">Screens &amp; video</p>
            <h2>Second screens and the video wall.</h2>
            <p>Put the stage or the cue list on another monitor or a TV in the wings — it follows the main window live. Send each piece’s back-wall video to a projector, TV or LED wall, kept in time with the track: fit it, fill it, fade it to black, and choose where the sound comes out.</p>
          </header>
          <div className="screens-grid reveal">
            <DisplayShot shot={SHOTS.screenStage} className="sg-stage" />
            <CardShot shot={SHOTS.outputs} className="sg-out" />
            <DisplayShot shot={SHOTS.screenCues} className="sg-cues" />
          </div>
        </div>
      </section>

      <section className="section" id="gobos">
        <div className="wrap">
          <header className="sec-head reveal">
            <p className="kicker">Looks &amp; gobos</p>
            <h2>The right gobo in every light.</h2>
            <p>Kinelight reads each fixture’s gobo wheel from its profile. Choose <b>Washes</b> and <b>Gobos</b> when you make a look and the washes take the colour while the spots take the gobos, movement and effects. These are gobos straight from Kinelight’s library.</p>
          </header>
          <div className="reveal"><GoboGallery /></div>
        </div>
      </section>

      <section className="section section-split" id="cues">
        <div className="wrap split">
          <div className="reveal">
            <p className="kicker">Shows</p>
            <h2>Acts, pieces, cues — on the music.</h2>
            <p className="lead">Build the night as acts and pieces. Each piece keeps its song, its back-wall video and its rehearsal video; record cues as the track plays and they sit on the music at the piece’s tempo. Print the cue sheet, check the show, press GO.</p>
          </div>
          <div className="reveal"><ShotOf k="shows" /></div>
        </div>
      </section>

      <section className="section pyro-band" id="pyro">
        <SparkFountain />
        <div className="wrap pyro-inner reveal">
          <p className="kicker kicker-warm">Pyro &amp; special effects</p>
          <h2>Light and pyro, one show.</h2>
          <p className="lead">Switch packs, launchers, flame, CO2 and cold spark: arm the system, then fire. Smoke, haze, fans and bubbles run on a level and stay on through Blackout.</p>
          <div className="pyro-shot"><MacShot shot={SHOTS.pyro} title="Kinelight — Pyro & SFX" /></div>
          <div className="hero-cta justify-center"><Link href="/pyro" className="btn btn-warm btn-lg">See the pyro in 3D</Link></div>
        </div>
      </section>

      <section className="section" id="more">
        <div className="wrap">
          <div className="card-grid">
            {EXTRA_FEATURES.map((f) => <div key={f.t} className="info-card reveal"><h3>{f.t}</h3><p>{f.b}</p></div>)}
          </div>
        </div>
      </section>

      <section className="section section-split" id="offline">
        <div className="wrap split flip">
          <div className="reveal">
            <p className="kicker">Sign in from the app</p>
            <h2>One click links the Mac. Then it works offline.</h2>
            <p className="lead">Open Kinelight and press <b>Sign in</b> — the app waits, faded, until you do. Your browser opens this site, you sign in, choose main or backup, and the Mac is linked. Nothing on this website can stop the light output during a show.</p>
            <ul className="ticks">
              <li>Main Mac runs the show; the backup is ready to take over</li>
              <li>Swap main and backup in the app or here — it updates live</li>
              <li>Checks in at least every 15 days, then works offline</li>
            </ul>
          </div>
          <div className="reveal"><CardShot shot={SHOTS.account} /></div>
        </div>
      </section>

      <section className="section" id="pricing">
        <div className="wrap narrow-wide">
          <header className="sec-head reveal text-center"><p className="kicker">Pricing</p><h2>Two plans. Switch any time.</h2><p className="lead mx-auto max-w-xl">Kinelight for control and patching; Kinelight Pro for busk, shows, pyro, the remotes, second screens, networking and tracking. Both include a main Mac and a backup Mac.</p></header>
          <div className="reveal"><PlanPicker /></div>
          <p className="mt-6 text-center"><Link href="/pricing" className="btn">Compare the plans</Link></p>
        </div>
      </section>

      <section className="section" id="faq">
        <div className="wrap narrow">
          <header className="sec-head reveal"><p className="kicker">Questions</p><h2>Good questions.</h2></header>
          <FaqList items={faqs} />
          <p className="mt-8 text-center"><Link href="/faq" className="btn">All questions</Link></p>
        </div>
      </section>

      <section className="final-cta">
        <div className="beam" style={{ left: "10%", ["--a" as string]: "-16deg", ["--b" as string]: "8deg" }} />
        <div className="beam warm" style={{ right: "12%", ["--a" as string]: "12deg", ["--b" as string]: "-8deg", animationDuration: "12s" }} />
        <div className="wrap reveal">
          <h2>Your next show starts here.</h2>
          <p className="lead">Make an account, activate, and sign in from the app. You could be programming in five minutes.</p>
          <div className="hero-cta justify-center">
            <Link href="/activate" className="btn btn-primary btn-lg">Activate Kinelight</Link>
            <Link href="/sign-in" className="btn btn-lg">Sign in</Link>
          </div>
        </div>
      </section>
    </>
  );
}
