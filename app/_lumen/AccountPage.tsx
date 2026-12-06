'use client';
import { Bug, Lightbulb, Send } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import AccountCard from './AccountCard';
import { licence } from './licence';
import { Button, PageHead } from './ui';

/** The Account tab (bottom of the side bar): your subscription and Macs, and a line straight to us. */
export default function AccountPage() {
  return (
    <div className="page">
      <PageHead eyebrow="ACCOUNT" title="Account & subscription" text="Your plan and what it switches on, this Mac and your other one — and ideas or problems, sent straight to us." />
      <AccountCard />
      <FeedbackCard />
    </div>
  );
}

function FeedbackCard() {
  useSyncExternalStore(licence.subscribe, () => licence.version, () => 0);
  const S = licence.status;
  const [kind, setKind] = useState<'feature' | 'problem'>('feature');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    setBusy(true); setMsg(null);
    const r = await licence.sendFeedback({ kind, title, body });
    setBusy(false);
    if (r.ok) { setTitle(''); setBody(''); setMsg({ ok: true, text: kind === 'feature' ? 'Sent — thank you. Every idea is read.' : 'Sent — we’ll look into it.' }); }
    else setMsg({ ok: false, text: r.error });
  };
  return (
    <section className="settings-card feedback-card">
      <div className="settings-section">
        <h2>{kind === 'feature' ? <Lightbulb size={16} /> : <Bug size={16} />} Request a feature or report a problem</h2>
        <p>Tell us what would make Kinelight better for your shows. It goes straight to the team, with this Mac’s name and Kinelight’s version.</p>
        <div className="protocol-cards">
          <button className={kind === 'feature' ? 'active' : ''} onClick={() => setKind('feature')}><strong>Feature idea</strong><span>Something you’d like Kinelight to do</span></button>
          <button className={kind === 'problem' ? 'active' : ''} onClick={() => setKind('problem')}><strong>Problem</strong><span>Something that isn’t working right</span></button>
        </div>
        <div className="field-grid">
          <label>{kind === 'feature' ? 'Your idea, in a line' : 'What went wrong, in a line'}<input value={title} maxLength={200} placeholder={kind === 'feature' ? 'e.g. Stream Deck page for looks' : 'e.g. Busk fader jumps on the iPad'} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>More detail (optional)<textarea value={body} rows={4} maxLength={10000} placeholder={kind === 'feature' ? 'How would you use it in a show?' : 'What were you doing when it happened?'} onChange={(e) => setBody(e.target.value)} /></label>
        </div>
        <div className="button-row">
          <Button disabled={busy || !title.trim() || !S?.linked} onClick={() => void send()}><Send size={14} />{busy ? 'Sending…' : 'Send'}</Button>
          {!S?.linked && <span className="muted-note">Sign in first, so we know who it’s from.</span>}
          {msg && <span className={msg.ok ? 'fb-ok' : 'acct-problem'}>{msg.text}</span>}
        </div>
      </div>
    </section>
  );
}
