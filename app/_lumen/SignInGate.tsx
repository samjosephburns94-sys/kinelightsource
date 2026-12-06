'use client';
import { CreditCard, Link2, LogOut, RefreshCw, Zap } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { licence, roleLabel, type Role } from './licence';
import { Button } from './ui';

/**
 * When the website says sign-in is required (Admin → Sign-in in the app — on unless switched off), a Mac that isn't
 * signed in to a live subscription shows the app faded, with this sign-in box on top. You choose whether this Mac
 * is your main or your backup, sign in on the website, and the app comes back. The lights keep running underneath —
 * nothing is cut, nothing is changed — but the app's keys and buttons wait until you're signed in.
 */
const noop = () => () => {};
const roleHint: Record<Role, string> = {
  show: 'Runs the show.',
  edit: 'Ready to take over the show — and for editing away from the venue.',
};

export default function SignInGate() {
  // `licence` is null while the page is pre-rendered (no window), so guard every use.
  useSyncExternalStore(licence ? licence.subscribe : noop, () => licence?.version ?? 0, () => 0);
  const S = licence?.status ?? null;
  const [role, setRole] = useState<Role | null>(null);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const visible = !!S && !!S.requireSignIn && !(S.linked && S.valid && !S.locked && !S.expired);

  // While the box is up, the app's keyboard shortcuts (GO, faders…) wait; typing in the box still works.
  useEffect(() => {
    if (!visible) return;
    const stop = (e: KeyboardEvent) => { if (!card.current?.contains(e.target as Node)) { e.stopImmediatePropagation(); if (e.key !== 'Tab') e.preventDefault(); } };
    window.addEventListener('keydown', stop, true);
    window.addEventListener('keyup', stop, true);
    return () => { window.removeEventListener('keydown', stop, true); window.removeEventListener('keyup', stop, true); };
  }, [visible]);

  if (!S || !visible) return null;
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const pick = role ?? S.role ?? 'show';
  const host = S.site.replace(/^https?:\/\//, '');
  const sub = S.account;
  const ended = S.linked && (sub?.status === 'ended' || sub?.status === 'off' || S.fileStatus === 'expired' || S.fileStatus === 'revoked' || (S.expired && !S.locked));
  const removed = S.linked && !ended && (S.fileStatus === 'removed' || S.fileStatus === 'missing' || S.locked);
  const finishing = S.linked && !ended && !removed;

  const roleCards = (
    <div className="sg-roles" role="radiogroup" aria-label="Main or backup">
      {(['show', 'edit'] as const).map((r) => (
        <button key={r} type="button" role="radio" aria-checked={pick === r} className={pick === r ? 'active' : ''} onClick={() => setRole(r)}>
          <strong>{roleLabel[r]}</strong><span>{roleHint[r]}</span>
        </button>
      ))}
    </div>
  );
  const pasteBox = (
    <details className="acct-paste" open={S.pending}>
      <summary>The website gave me a link code instead</summary>
      <div className="acct-row"><input value={paste} placeholder="klt_…" onChange={(e) => setPaste(e.target.value)} aria-label="Link code" /><Button variant="outline" disabled={busy || !paste.trim()} onClick={() => run(async () => { if (await licence.pasteToken(paste)) setPaste(''); })}>Link</Button></div>
    </details>
  );

  return (
    <div className="signin-gate" role="dialog" aria-modal="true" aria-labelledby="sg-title">
      <div className="sg-card" ref={card}>
        <div className="sg-mark"><Zap size={20} strokeWidth={2.4} /></div>
        {ended ? (
          <>
            <h2 id="sg-title">Your subscription has ended</h2>
            <p>{S.user ? `${S.user} — ` : ''}renew it to carry on using Kinelight on this Mac. It comes back by itself a few seconds after you pay.</p>
            {S.policyMessage && <p className="sg-msg">{S.policyMessage}</p>}
            <Button disabled={busy} onClick={() => licence.renew()}><CreditCard size={15} />Renew on {host}</Button>
            <div className="sg-row">
              <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => licence.refresh())}><RefreshCw size={13} />Check again</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => licence.unlink())}><LogOut size={13} />Use another account</Button>
            </div>
          </>
        ) : finishing ? (
          <>
            <h2 id="sg-title">Finishing signing in…</h2>
            <p>This Mac is linked. Kinelight is fetching its licence from {host}.</p>
            {S.problem && <p className="acct-problem">{S.problem}</p>}
            <div className="sg-row">
              <Button disabled={busy} onClick={() => run(() => licence.refresh())}><RefreshCw size={15} />Check now</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => licence.unlink())}><LogOut size={13} />Start again</Button>
            </div>
          </>
        ) : (
          <>
            <h2 id="sg-title">{removed ? 'This Mac was signed out' : 'Sign in to Kinelight'}</h2>
            <p>{removed ? 'It was removed from your Kinelight account. Sign in again to use it.' : 'Sign in with your Kinelight account to use this Mac. Is it your main Mac or your backup?'}</p>
            {S.policyMessage && <p className="sg-msg">{S.policyMessage}</p>}
            {roleCards}
            <Button disabled={busy} onClick={() => run(() => licence.link(pick, ''))}><Link2 size={15} />Sign in on {host}</Button>
            {S.pending && <span className="acct-wait"><span className="gen-spin" />Finish in your browser — sign in, then choose main or backup</span>}
            {pasteBox}
          </>
        )}
        {licence?.error && <p className="acct-problem">{licence.error}</p>}
        <small>The lights keep running while this is showing.</small>
      </div>
    </div>
  );
}
