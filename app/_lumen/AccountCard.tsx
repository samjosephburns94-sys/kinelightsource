'use client';
import { CheckCircle2, Copy, CreditCard, ExternalLink, KeyRound, Link2, Lock, MonitorCog, RefreshCw, TriangleAlert, Unlink } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { featureNames, featureText, isOnline, licence, roleLabel, type Role } from './licence';
import { Button } from './ui';

const ago = (t: number | null) => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const roleHint: Record<Role, string> = {
  show: 'Runs the show: every feature and light output.',
  edit: 'Ready to take over the show, and for editing away from the venue.',
};

/**
 * Settings › Account & subscription: link this Mac to your Kinelight account on the website, see your subscription
 * (plan, renewal, activation code, billing), make this Mac your main or your backup, and see both Macs live.
 * Works offline once linked; a licence problem never stops the lights.
 */
export default function AccountCard() {
  useSyncExternalStore(licence.subscribe, () => licence.version, () => 0);
  const S = licence.status;
  const demo = licence.isDemo();
  const [role, setRole] = useState<Role>('show');
  const [name, setName] = useState('');
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [adv, setAdv] = useState(false);
  const [site, setSite] = useState('');
  const [copied, setCopied] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  if (!S) return <section className="settings-card"><div className="settings-section"><h2><KeyRound size={16} /> Account &amp; subscription</h2><p>{licence.error || 'Checking…'}</p></div></section>;
  const sub = S.account ?? null;
  const roleCards = (cur: Role, set: (r: Role) => void) => (
    <div className="protocol-cards" role="radiogroup" aria-label="Main or backup">
      {(['show', 'edit'] as const).map((r) => <button key={r} role="radio" aria-checked={cur === r} className={cur === r ? 'active' : ''} onClick={() => set(r)}><strong>{roleLabel[r]}</strong><span>{roleHint[r]}</span></button>)}
    </div>
  );
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* select it by hand */ } };

  return (
    <section className="settings-card account-card">
      <div className="settings-section">
        <h2><KeyRound size={16} /> Account &amp; subscription</h2>
        {!S.linked ? (
          <>
            <p>Sign in to your Kinelight account on <b>{S.site.replace(/^https?:\/\//, '')}</b> to link this Mac. After that it works offline. Each subscription has a <b>main Mac</b> and a <b>backup Mac</b>.</p>
            {roleCards(role, setRole)}
            <div className="field-grid two">
              <label>Name for this Mac<input value={name} placeholder={S.machineName} onChange={(e) => setName(e.target.value)} /></label>
            </div>
            <div className="button-row">
              <Button disabled={busy} onClick={() => run(() => licence.link(role, name))}><Link2 size={15} />Sign in &amp; link this Mac</Button>
              {S.pending && <span className="acct-wait"><span className="gen-spin" />Finish in your browser — sign in, then choose main or backup</span>}
            </div>
            <details className="acct-paste" open={S.pending}>
              <summary>The website gave me a link code instead</summary>
              <div className="acct-row"><input value={paste} placeholder="klt_…" onChange={(e) => setPaste(e.target.value)} aria-label="Link code" /><Button variant="outline" disabled={busy || !paste.trim()} onClick={() => run(async () => { if (await licence.pasteToken(paste)) setPaste(''); })}>Link</Button></div>
            </details>
          </>
        ) : (
          <>
            <div className={'acct-status' + (S.valid && !S.stale ? ' ok' : ' warn')}>
              {S.valid && !S.stale ? <CheckCircle2 size={18} /> : <TriangleAlert size={18} />}
              <div>
                <b>{S.valid ? (S.stale ? 'Needs to check in' : `${S.plan || 'Kinelight'} — active`) : S.locked ? (sub?.status === 'ended' ? 'Your subscription has ended' : 'This Mac was removed from your account') : S.expired ? 'Your subscription has ended' : S.problem ? 'Not active yet' : 'Linked — start your subscription'}</b>
                <small>
                  {S.user ? `${S.user} · ` : ''}{S.machineName} · {roleLabel[S.role]}
                  {S.valid && S.refreshBy ? ` · works offline until ${day(S.refreshBy)}` : ''}
                </small>
                {S.valid && S.stale && <small>Paid extras are paused until this Mac goes online — your show still runs.</small>}
                {!S.output && <small>Backup Mac, edit only: light output is off on this Mac.</small>}
              </div>
            </div>
            {S.problem && <p className="acct-problem">{S.problem}</p>}

            <div className="acct-block">
              <h3>This Mac</h3>
              <div className="acct-seg" role="radiogroup" aria-label="This Mac is">
                {(['show', 'edit'] as const).map((r) => (
                  <button key={r} role="radio" aria-checked={S.role === r} className={S.role === r ? 'active' : ''} disabled={busy} onClick={() => { if (S.role !== r) void run(() => licence.setRole(r)); }}>{roleLabel[r]}</button>
                ))}
              </div>
              <p className="muted-note">{roleHint[S.role]} {S.moved ? <b>{S.moved.name} is now your {S.moved.role === 'edit' ? 'backup' : 'main'} Mac.</b> : 'Swap any time — your account page updates straight away.'}</p>
            </div>

            {sub && (
              <div className="acct-block">
                <h3>Subscription</h3>
                <div className="acct-facts">
                  <div><span>Plan</span><b>{sub.plan}</b></div>
                  <div><span>Status</span><b className={sub.status === 'active' ? 'ok' : 'bad'}>{sub.status === 'active' ? 'Active' : sub.status === 'off' ? 'Switched off' : 'Ended'}</b></div>
                  <div><span>{sub.status === 'active' ? (sub.renews ? 'Renews' : 'Ends') : 'Ended'}</span><b>{sub.ends ? day(sub.ends) : 'No end date'}</b></div>
                  <div><span>Paid by</span><b>{sub.paidBy}</b></div>
                </div>
                <div className="acct-code">
                  <span>Activation code</span>
                  <code>{sub.code}</code>
                  {!sub.code.includes('…') && <Button variant="outline" size="sm" onClick={() => void copy(sub.code)}><Copy size={12} />{copied ? 'Copied' : 'Copy'}</Button>}
                </div>
                <div className="button-row">
                  {sub.portal && <Button variant="outline" size="sm" onClick={() => window.open(sub.portal!, '_blank')}><CreditCard size={13} />Manage billing</Button>}
                  <Button variant="outline" size="sm" onClick={() => licence.open('/subscriptions')}><ExternalLink size={13} />Subscriptions page</Button>
                  {sub.status !== 'active' && <Button size="sm" onClick={() => licence.renew()}><CreditCard size={13} />Renew</Button>}
                </div>
              </div>
            )}

            {sub && sub.macs.length > 0 && (
              <div className="acct-block">
                <h3>Your Macs <span className="acct-live"><i />Live</span></h3>
                <ul className="acct-macs">
                  {sub.macs.map((m) => {
                    const on = m.thisMac || isOnline(m);
                    return (
                      <li key={m.id} className={on ? 'on' : ''}>
                        <i aria-hidden="true" />
                        <b>{m.name}</b>
                        {m.thisMac && <em>This Mac</em>}
                        <span>{roleLabel[m.role]}</span>
                        <small>{on ? 'Online' : `Last seen ${ago(m.lastSeen ? Date.parse(m.lastSeen) : null)}`}</small>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="acct-block">
              <h3>{S.valid ? 'Switched on in this Mac' : 'What your plan would switch on'}</h3>
              <ul className="acct-feat-list">
                {demo && (
                  <li className="on">
                    <CheckCircle2 size={14} />
                    <div><b>The Control page<em>Demo</em></b><small>Faders, looks, GO, the cue stack and the stage in plan and 3D — on the festival demo stage.</small></div>
                  </li>
                )}
                {Object.entries(featureNames).map(([k, label]) => {
                  const on = S.valid && (k === 'core' ? !demo : S.features.includes(k));
                  return (
                    <li key={k} className={on ? 'on' : ''}>
                      {on ? <CheckCircle2 size={14} /> : <Lock size={13} />}
                      <div><b>{label}{!on && (k !== 'core' ? <em>Kinelight Pro</em> : demo ? <em>Kinelight</em> : null)}</b><small>{featureText[k]}</small></div>
                    </li>
                  );
                })}
              </ul>
              {demo && (
                <div className="acct-upgrade">
                  <span>This Mac is on a <b>demo</b>: just the Control page, and nothing goes to the lights. Subscribe and everything in your plan opens up here within half a minute.</span>
                  <Button size="sm" onClick={() => licence.open('/pricing')}><CreditCard size={13} />See the plans</Button>
                </div>
              )}
              {!demo && S.valid && Object.keys(featureNames).some((k) => k !== 'core' && !S.features.includes(k)) && (
                <div className="acct-upgrade">
                  <span>Locked parts open as soon as you move to <b>Kinelight Pro</b> — this Mac picks it up within half a minute.</span>
                  <Button size="sm" onClick={() => licence.renew()}><CreditCard size={13} />Upgrade to Kinelight Pro</Button>
                </div>
              )}
            </div>
            {(!S.valid || !S.plan) && <p className="muted-note">Got a code? Enter it on your account page — this Mac picks the subscription up by itself a few seconds later.</p>}
            <div className="button-row">
              <Button variant="outline" disabled={busy} onClick={() => run(() => licence.refresh())}><RefreshCw size={14} />Check now</Button>
              {(!S.valid || !S.plan) && <Button onClick={() => licence.enterCode()}><KeyRound size={14} />Enter an activation code</Button>}
              <Button variant="outline" onClick={() => licence.open('/subscriptions')}><ExternalLink size={14} />Manage subscription</Button>
              <Button variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Unlink this Mac? Your subscription stays on your account; sign in again any time.')) void run(() => licence.unlink()); }}><Unlink size={14} />Unlink this Mac</Button>
              <span className="muted-note">Checked {ago(S.lastRefresh)}</span>
            </div>
          </>
        )}
        {licence.error && <p className="acct-problem">{licence.error}</p>}
        <details className="acct-adv" open={adv} onToggle={(e) => setAdv((e.target as HTMLDetailsElement).open)}>
          <summary><MonitorCog size={13} /> Advanced</summary>
          <div className="field-grid two">
            <label>Website<input value={site || S.site} onChange={(e) => setSite(e.target.value)} onBlur={() => { if (site && site !== S.site) void licence.settings({ site }); }} /></label>
            <label>This Mac’s id<input value={S.machine} readOnly /></label>
          </div>
          <p className="muted-note">Leave this as kinelight.brnzy.co.uk unless you’re testing another copy of the website.</p>
        </details>
      </div>
    </section>
  );
}
