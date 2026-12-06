'use client';
import { Lock, LogIn, RefreshCw, Sparkles } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { featureNames, featureText, licence, planOf } from './licence';
import { Button } from './ui';

/**
 * Plans in the app: Kinelight (control & patching) and Kinelight Pro (everything). A part that isn't in this Mac's
 * plan shows this instead — what it is, which plan has it, and Upgrade. Upgrading on the website unlocks it here
 * within half a minute, by itself. Locking a screen never changes what's going to the lights.
 */
const noop = () => () => {};

/** Re-renders when the licence changes; true when the feature is on (or before the bridge has answered). */
export function useCan(feature?: string) {
  useSyncExternalStore(licence ? licence.subscribe : noop, () => licence?.version ?? 0, () => 0);
  return !feature || !licence || licence.can(feature);
}

export default function Locked({ feature, children, inline = false, name: screen }: { feature: string; children: React.ReactNode; inline?: boolean; name?: string }) {
  const can = useCan(feature);
  if (can) return <>{children}</>;
  const S = licence?.status ?? null;
  // Demo licences: only the Control page.
  if (licence?.isDemo()) return <DemoLocked inline={inline} name={screen || featureNames[feature] || 'This part'} pro={feature !== 'core'} />;
  const name = featureNames[feature] || feature;
  const signedIn = !!S?.linked && !!S?.valid;
  const plan = S?.account?.plan || S?.plan || 'Kinelight';
  const tier = planOf(feature);
  return (
    <div className={inline ? 'locked-inline' : 'locked-page'}>
      <div className="locked-card">
        <div className="lk-icon"><Lock size={inline ? 16 : 20} /></div>
        <p className="eyebrow">{tier.toUpperCase()}</p>
        <h2>{name} is part of {tier}</h2>
        <p>{featureText[feature] || ''}</p>
        <p className="lk-plan">{signedIn ? <>This Mac is on <b>{plan}</b>, which doesn’t include it. Shows that already use it still play.</> : <>Sign in with a {tier} subscription to use it.</>}</p>
        <div className="button-row">
          {signedIn
            ? <Button onClick={() => licence.renew()}><Sparkles size={14} />Upgrade to {tier}</Button>
            : <Button onClick={() => licence.open('/subscriptions')}><LogIn size={14} />See the plans</Button>}
          <Button variant="outline" onClick={() => void licence.refresh()}><RefreshCw size={13} />I’ve upgraded — check now</Button>
        </div>
        {!inline && <small>Upgrade on the website and this unlocks by itself within half a minute. Your show and the lights carry on as they are.</small>}
      </div>
    </div>
  );
}

/** In a demo: what isn't included, and how to get it. */
function DemoLocked({ inline, name, pro }: { inline: boolean; name: string; pro: boolean }) {
  return (
    <div className={inline ? 'locked-inline' : 'locked-page'}>
      <div className="locked-card">
        <div className="lk-icon"><Lock size={inline ? 16 : 20} /></div>
        <p className="eyebrow">KINELIGHT DEMO</p>
        <h2>{name} isn’t in the demo</h2>
        <p>The demo is the Control page on the festival stage — fire looks, ride the faders, press GO and watch it in 3D. {pro ? `${name} comes with Kinelight Pro.` : 'Patching your own lights, building your stage and sending to the rig come with a subscription.'}</p>
        <div className="button-row">
          <Button onClick={() => licence.open('/pricing')}><Sparkles size={14} />See the plans</Button>
          <Button variant="outline" onClick={() => void licence.refresh()}><RefreshCw size={13} />I’ve subscribed — check now</Button>
        </div>
        {!inline && <small>Subscribe on the website and this Mac unlocks by itself within half a minute — the demo stage stays as it is.</small>}
      </div>
    </div>
  );
}
