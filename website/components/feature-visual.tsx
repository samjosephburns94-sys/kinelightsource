import { CardShot, DisplayShot, IpadShot, MacShot, PhoneShot } from "@/components/shots";
import { SHOTS, type ShotKey } from "@/lib/shots";

const TITLES: Partial<Record<ShotKey, string>> = {
  control: "Control", control3d: "Control · 3D", busk: "Busk", buskWindows: "Busk · Add a window", shows: "Shows", stage: "Stage",
  patch: "Fixtures", looks: "Looks", pyro: "Pyro & SFX", output: "Output · Art-Net & sACN", network: "Network monitor",
  screenStage: "Second screen · Stage", screenCues: "Second screen · Cue list",
};

/** One real screenshot in the right frame for where it comes from. */
export function ShotOf({ k, className = "", eager = false }: { k: ShotKey; className?: string; eager?: boolean }) {
  const s = SHOTS[k];
  if (k.startsWith("ipad")) return <IpadShot shot={s} className={className} />;
  if (k.startsWith("phone")) return <PhoneShot shot={s} className={className} />;
  if (k === "outputs" || k === "account") return <CardShot shot={s} className={className} />;
  if (k.startsWith("screen")) return <DisplayShot shot={s} className={className} />;
  return <MacShot shot={s} title={`Kinelight — ${TITLES[k] ?? ""}`} className={className} eager={eager} />;
}

/** A feature's screenshots: the main one, with a second tucked in front of it. */
export function FeatureVisual({ shots }: { shots: ShotKey[] }) {
  const [a, b] = shots;
  if (!b) return <ShotOf k={a} />;
  const small = b.startsWith("phone") ? "vis-phone" : b === "outputs" || b === "account" ? "vis-card" : "";
  return (
    <div className={`vis-stack ${small}`}>
      <ShotOf k={a} className="vis-main" />
      <ShotOf k={b} className="vis-side" />
    </div>
  );
}
