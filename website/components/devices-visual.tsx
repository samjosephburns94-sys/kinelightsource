import { IpadShot, MacShot, PhoneShot } from "@/components/shots";
import { SHOTS } from "@/lib/shots";

/** Kinelight across its devices: the laptop, an iPad and a phone (real screenshots), a pad controller and a key deck. */
export function DevicesVisual() {
  const pads = Array.from({ length: 64 }, (_, i) => i);
  const lit = (i: number) => {
    const r = Math.floor(i / 8), c = i % 8;
    if (r === 0) return "#a3e635";
    if (r === 1 && c < 5) return "#38bdf8";
    if (r === 2 && c < 6) return ["#f97316", "#f43f5e", "#a855f7", "#facc15", "#22d3ee", "#ffffff"][c];
    if (r === 7 && c === 0) return "#ef4444";
    return "";
  };
  const keys = ["GO", "BACK", "B/O", "TAP", "L1", "L2", "L3", "L4", "C12", "FX", "HAZE", "FULL", "HALF", "REC", "◆"];
  return (
    <div className="devices-vis" aria-label="Kinelight on a laptop, an iPad and a phone, with a pad controller and a key deck">
      <MacShot shot={SHOTS.control} className="dv-laptop" />
      <IpadShot shot={SHOTS.ipadControl} className="dv-ipad" />
      <PhoneShot shot={SHOTS.phoneRun} className="dv-phone" />
      <div className="dv-pads" aria-hidden="true">
        <div className="dv-grid">{pads.map((i) => <i key={i} style={lit(i) ? { background: lit(i), boxShadow: `0 0 10px ${lit(i)}88` } : undefined} />)}</div>
        <div className="dv-faders">{Array.from({ length: 9 }, (_, i) => <b key={i} style={{ ["--p" as string]: `${[70, 55, 80, 40, 65, 30, 50, 75, 90][i]}%` }} />)}</div>
      </div>
      <div className="dv-deck" aria-hidden="true">{keys.map((k, i) => <i key={k} className={i === 0 ? "go" : i === 2 ? "bo" : ""}>{k}</i>)}</div>
    </div>
  );
}
