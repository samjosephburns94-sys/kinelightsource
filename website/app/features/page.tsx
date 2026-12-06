import Link from "next/link";
import { FeatureVisual } from "@/components/feature-visual";
import { GoboGallery } from "@/components/mocks";
import { EXTRA_FEATURES, FEATURE_GROUPS } from "@/lib/content";
import { DevicesVisual } from "@/components/devices-visual";
import { cheapest, money, planInfo } from "@/lib/plans";
import { applyLivePrices } from "@/lib/prices";

/** Feature groups that are Kinelight Pro only. */
const PRO_ONLY: Record<string, true> = { busk: true, shows: true, pyro: true, remote: true, network: true, screens: true };

export const metadata = {
  title: "Features",
  description: "Control, busk, shows and cues, stage & 3D, looks with the right gobo, pyro & SFX, the iPad & phone remote, MIDI controllers and Stream Deck, Art-Net & sACN, second screens and the video wall.",
};

export default async function FeaturesPage() {
  await applyLivePrices(); // prices can be changed in Admin
  return (
    <>
      <section className="page-hero">
        <div className="grid-floor absolute inset-0 opacity-50" />
        <div className="beam" style={{ left: "12%", ["--a" as string]: "-14deg", ["--b" as string]: "10deg" }} />
        <div className="beam warm" style={{ right: "10%", ["--a" as string]: "10deg", ["--b" as string]: "-12deg", animationDuration: "12s" }} />
        <div className="wrap relative">
          <p className="kicker">Features</p>
          <h1>Everything a show needs.<br /><span className="text-muted">Shown as it really is.</span></h1>
          <p className="lead max-w-2xl">Every screenshot here is Kinelight itself, running a real show. A lighting desk, a busk surface, a timeline, a pyro controller, a network monitor and a remote — in one app on your Mac.</p>
          <nav className="toc" aria-label="Jump to">
            {FEATURE_GROUPS.map((g) => <a key={g.id} href={`#${g.id}`}>{g.kicker}</a>)}
            <Link href="/pyro" className="toc-warm">Pyro in 3D</Link>
          </nav>
        </div>
      </section>

      {FEATURE_GROUPS.map((g, i) => (
        <section key={g.id} id={g.id} className="section feature-row">
          <div className={`wrap split ${i % 2 ? "flip" : ""}`}>
            <div className="reveal">
              <p className="kicker">{g.kicker}{PRO_ONLY[g.id] && <span className="pro-tag">Kinelight Pro</span>}</p>
              <h2>{g.title}</h2>
              <p className="lead">{g.lead}</p>
              <ul className="ticks">{g.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
            <div className="reveal">{g.id === "devices" ? <DevicesVisual /> : <FeatureVisual shots={g.shots} />}</div>
          </div>
          {g.id === "looks" && <div className="wrap mt-16 reveal"><GoboGallery /></div>}
        </section>
      ))}

      <section className="section feature-row">
        <div className="wrap">
          <header className="sec-head reveal"><p className="kicker">And also</p><h2>The things you only notice when they’re missing.</h2></header>
          <div className="card-grid">{EXTRA_FEATURES.map((f) => <div key={f.t} className="info-card reveal"><h3>{f.t}</h3><p>{f.b}</p></div>)}</div>
        </div>
      </section>

      <section className="final-cta">
        <div className="wrap reveal">
          <h2>From {money(cheapest.price)} a month.</h2>
          <p className="lead">Kinelight for control and patching, or all of it with Kinelight Pro for {money(planInfo("kinelight-pro")!.price)}. A main Mac and a backup Mac included either way.</p>
          <div className="hero-cta justify-center">
            <Link href="/pricing" className="btn btn-primary btn-lg">See the plans</Link>
            <Link href="/faq" className="btn btn-lg">Read the FAQ</Link>
          </div>
        </div>
      </section>
    </>
  );
}
