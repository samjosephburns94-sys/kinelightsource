/**
 * The two plans and what each one switches on. Shared by the public pages, the account pages, Admin and the
 * Stripe webhook. The database (plans, features, plan_features) is what the app is actually told — Admin →
 * Plans can tick and untick features per plan; these are the starting point and the words for the pages.
 */
export type PlanId = "kinelight" | "kinelight-pro";

export type FeatureInfo = { key: string; name: string; description: string };
export const FEATURES: FeatureInfo[] = [
  { key: "core", name: "Control & patching", description: "Control page, groups, looks, stage & 3D, 670 fixture profiles, one Art-Net or sACN output, the APC mini and MIDI controllers" },
  { key: "busk", name: "Busk", description: "The busk page: effect windows, masters and the busk fader" },
  { key: "timecode", name: "Shows & timeline", description: "Acts, pieces and cues on the music, timeline lanes and live REC" },
  { key: "pyro", name: "Pyro & SFX", description: "Arm and fire, switch packs, haze and smoke on a level" },
  { key: "phone_remote", name: "iPad & phone remote", description: "Control, Busk and Stage on the iPad; Run, Faders, Cues and Focus on the phone" },
  { key: "video_wall", name: "Second screens & video", description: "Stage or cue list on extra screens, and the back-wall video on a display" },
  { key: "network", name: "Art-Net & sACN network", description: "As many nodes as you need, Find nodes, the live network monitor and OSC" },
  { key: "tracking", name: "Camera tracking", description: "Follow dancers from a camera or a rehearsal video" },
  { key: "ai_help", name: "AI looks", description: "Describe a look in your own words and Kinelight builds it" },
];
export const featureName = (key: string) => FEATURES.find((f) => f.key === key)?.name ?? key.replace(/_/g, " ");

/** price/pence are the starting prices; Admin can change them (lib/prices.ts applyLivePrices updates these objects). `past` = earlier prices, still matched to the plan. */
export type PlanInfo = { id: PlanId; name: string; price: number; pence: number; past?: number[]; tagline: string; features: string[]; highlights: string[] };
export const PLANS: PlanInfo[] = [
  {
    id: "kinelight", name: "Kinelight", price: 49.99, pence: 4999,
    tagline: "Control and patching — the bare essentials.",
    features: ["core"],
    highlights: ["Control: groups, faders, GO, looks", "Patch 670 fixture profiles by typing", "Stage plan and 3D", "One Art-Net or sACN output", "APC mini and MIDI controllers", "Main Mac + backup Mac"],
  },
  {
    id: "kinelight-pro", name: "Kinelight Pro", price: 99, pence: 9900,
    tagline: "Everything Kinelight does.",
    features: FEATURES.map((f) => f.key),
    highlights: ["Everything in Kinelight", "Busk, shows and the timeline", "Pyro & SFX", "iPad & phone remote", "Second screens and the video wall", "Art-Net & sACN network, monitor and OSC", "Camera tracking and AI looks"],
  },
];
export const CURRENCY = "£";
export const money = (price: number) => `${CURRENCY}${Number.isInteger(price) ? price : price.toFixed(2)}`;
export const planInfo = (id: string) => PLANS.find((p) => p.id === id);
export const cheapest = PLANS[0];
export const isPlanId = (v: unknown): v is PlanId => PLANS.some((p) => p.id === v);

/**
 * Which plan a Stripe amount (in pence, before discounts) paid for. Exact match first; otherwise the dearest plan
 * it covers; otherwise the cheapest. `exact` says whether it matched a price on this page.
 */
export function planForAmount(pence: number | null | undefined): { plan: PlanId; exact: boolean } {
  if (pence == null) return { plan: cheapest.id, exact: false };
  const hit = PLANS.find((p) => p.pence === pence) ?? PLANS.find((p) => p.past?.includes(pence));
  if (hit) return { plan: hit.id, exact: true };
  const covered = PLANS.filter((p) => p.pence <= pence).sort((a, b) => b.pence - a.pence)[0];
  return { plan: (covered ?? cheapest).id, exact: false };
}
