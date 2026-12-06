import Link from "next/link";
import { PyroStage } from "@/components/pyro-stage";
import { FaqList } from "@/components/mocks";
import { IpadShot, MacShot } from "@/components/shots";
import { FAQ } from "@/lib/content";
import { money, planInfo } from "@/lib/plans";
import { SHOTS } from "@/lib/shots";
import { applyLivePrices } from "@/lib/prices";

export const metadata = {
  title: "Pyro & special effects",
  description: "Switch packs, launchers, flame, CO2 and cold spark, armed then fired — with haze, smoke and fans on a level — in the same show as your lights.",
};

const CARDS = [
  { t: "Arm, then fire", b: "Hold to arm the system, arm each device, then hold to fire. Disarm all is one press — and it disarms itself after ten minutes." },
  { t: "On the music", b: "Pyro and effects cues sit on the same timeline as your lighting, so the gerbs land on the beat every single night." },
  { t: "Every kind of device", b: "Switch packs and relays, launchers, flame, CO2 jets and cold spark — patched like any other fixture." },
  { t: "Atmosphere on a level", b: "Smoke machines, hazers, fans and bubbles are set to a level. They ignore the Grand Master and Blackout, so the room stays hazy." },
  { t: "Safe by default", b: "Pyro only goes when the system is armed, the device is armed and you fire it — by hand, or from its own lane on the timeline. Looks, cues, effects and group faders never fire it." },
  { t: "People stay in charge", b: "Kinelight isn’t a certified pyrotechnic firing system. Use each device’s own hardware interlock and a licensed operator, and keep the area clear." },
];

export default async function PyroPage() {
  await applyLivePrices(); // prices can be changed in Admin
  const faqs = FAQ.find((g) => g.title.startsWith("Pyro"))?.items ?? [];
  return (
    <>
      <section className="pyro-hero">
        <PyroStage />
        <div className="pyro-copy">
          <p className="kicker kicker-warm">Pyro &amp; special effects</p>
          <h1>Light and pyro.<br /><span>One show file.</span></h1>
          <p className="lead">Fire gerbs on the drop, roll haze through the beams and hit the confetti on the final chord — cued beside your lighting, armed before anything can go.</p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <header className="sec-head reveal">
            <p className="kicker">The real thing</p>
            <h2>This is the Pyro &amp; SFX page.</h2>
            <p>Pyro on the left — armed, then fired. Special effects on the right — smoke, haze and fans, set to a level. Here it is armed, with a switch pack and a hazer patched.</p>
          </header>
          <div className="reveal"><MacShot shot={SHOTS.pyro} title="Kinelight — Pyro & SFX" className="glow-warm" /></div>
        </div>
      </section>

      <section className="section pt-0">
        <div className="wrap">
          <div className="card-grid">
            {CARDS.map((c) => <div key={c.t} className="info-card reveal"><h3>{c.t}</h3><p>{c.b}</p></div>)}
          </div>
        </div>
      </section>

      <section className="section section-split">
        <div className="wrap split">
          <div className="reveal">
            <p className="kicker">Cued on the music</p>
            <h2>The gerbs hit on the drop. Every night.</h2>
            <p className="lead">Pyro and effects live on the same timeline as your lights — here as lanes on the iPad, right under the cues. Record the cue as the track plays, nudge it onto the drop, and arm when you’re ready to run the show.</p>
          </div>
          <div className="reveal"><IpadShot shot={SHOTS.ipadControl} /></div>
        </div>
      </section>

      <section className="section">
        <div className="wrap narrow">
          <header className="sec-head reveal"><p className="kicker">Pyro questions</p><h2>Before you light the fuse.</h2></header>
          <FaqList items={faqs} />
        </div>
      </section>

      <section className="final-cta">
        <div className="wrap reveal">
          <h2>Pyro is included. So is everything else.</h2>
          <p className="lead">Pyro &amp; SFX is part of Kinelight Pro — {money(planInfo("kinelight-pro")!.price)} a month for the whole of Kinelight.</p>
          <div className="hero-cta justify-center">
            <Link href="/activate" className="btn btn-warm btn-lg">Get Kinelight</Link>
            <Link href="/features" className="btn btn-lg">All features</Link>
          </div>
        </div>
      </section>
    </>
  );
}
