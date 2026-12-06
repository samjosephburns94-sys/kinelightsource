'use client';
/**
 * First run on a Mac: a pop-up that walks through the permissions Kinelight needs and switches each one on.
 * Microphone and Camera can be asked for from here (macOS shows its own prompt); Local Network, Automation and Files
 * can only be switched on in System Settings, so those rows open the right page. It shows by itself the first time,
 * and again after an update if macOS has forgotten the answers (a new build counts as a new app). Settings › This Mac
 * opens it at any time. In a browser (no Mac app) it never shows.
 */
import { Check, ExternalLink, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, Modal } from './ui';

type Status = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';
type MacApi = { mac?: boolean; perms?: () => Promise<Record<string, Status>>; askPerm?: (kind: 'microphone' | 'camera') => Promise<boolean>; openPerm?: (pane: string) => Promise<void> };
const api = () => (typeof window === 'undefined' ? undefined : (window as unknown as { kinelight?: MacApi }).kinelight);
const KEY = 'kinelight-perms-done';
const EVENT = 'kinelight:permissions';
/** Open the pop-up from anywhere (Settings). */
export const openPermissions = () => window.dispatchEvent(new Event(EVENT));
export const hasPermissionsSetup = () => !!api()?.perms;

const rows: { key: string; name: string; why: string; without: string; ask?: 'microphone' | 'camera'; needed?: boolean }[] = [
  { key: 'LocalNetwork', name: 'Local Network', why: 'Sends Art-Net and sACN to your nodes, and talks to the iPad and phone remote, OSC and a backup Mac.', without: 'No light output and no remotes.', needed: true },
  { key: 'Microphone', name: 'Microphone', why: 'Lets Kinelight list your audio outputs and follow the beat of the room.', without: 'Sound only plays on the Mac’s default output.', ask: 'microphone', needed: true },
  { key: 'Camera', name: 'Camera', why: 'Camera tracking and follow spots.', without: 'Tracking shows no picture.', ask: 'camera' },
  { key: 'Automation', name: 'Automation (Spotify)', why: 'Spotify steps in the running order.', without: 'Spotify steps do nothing.' },
  { key: 'FilesAndFolders', name: 'Files and Folders', why: 'Your show folder, if it is on the Desktop or in Documents.', without: 'Saves and media can’t be read from there.' },
];

export default function PermissionsSetup() {
  const [open, setOpen] = useState(false);
  const [st, setSt] = useState<Record<string, Status>>({});
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const refresh = useCallback(async () => { try { const v = await api()?.perms?.(); if (v) setSt(v); return v; } catch { return undefined; } }, []);
  useEffect(() => {
    if (!api()?.perms) return;
    const show = () => { setOpen(true); void refresh(); };
    window.addEventListener(EVENT, show);
    void api()!.perms!().then((v) => { setSt(v); let done = false; try { done = localStorage.getItem(KEY) === '1'; } catch { /* ignore */ } if (!done || v?.microphone === 'not-determined') setOpen(true); }).catch(() => {});
    return () => window.removeEventListener(EVENT, show);
  }, [refresh]);
  // Coming back from System Settings: read the answers again.
  useEffect(() => { if (!open) return; const f = () => void refresh(); window.addEventListener('focus', f); return () => window.removeEventListener('focus', f); }, [open, refresh]);
  if (!open) return null;
  const close = () => { try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ } setOpen(false); };
  const allow = async (r: (typeof rows)[number]) => {
    const cur = r.ask ? st[r.ask] : undefined;
    if (r.ask && cur !== 'denied' && cur !== 'restricted') { await api()?.askPerm?.(r.ask); await refresh(); }
    else { await api()?.openPerm?.(r.key); setSeen((s) => ({ ...s, [r.key]: true })); }
  };
  return (
    <Modal onClose={close} title="Let Kinelight use this Mac" eyebrow="FIRST-TIME SETUP">
      <p className="muted-note">macOS asks before an app can use the network, sound devices or the camera. Go down the list once; you can change any of these later in System Settings › Privacy &amp; Security.</p>
      <div className="perm-list">
        {rows.map((r) => {
          const s = r.ask ? st[r.ask] : undefined, on = s === 'granted';
          return (
            <div key={r.key} className="perm-row" style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--line, #2a2f3a)' }}>
              <div style={{ flex: 1 }}>
                <b>{r.name}</b>{r.needed && <small style={{ marginLeft: 8, opacity: 0.7 }}>needed</small>}
                <div className="muted-note" style={{ margin: '2px 0 0' }}>{r.why} <span style={{ opacity: 0.75 }}>Without it: {r.without}</span></div>
              </div>
              {on ? <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Check size={14} />On</span>
                : <Button size="sm" variant={r.needed ? 'default' : 'outline'} onClick={() => void allow(r)}>{r.ask && s !== 'denied' && s !== 'restricted' ? 'Allow' : <><ExternalLink size={12} />{seen[r.key] ? 'Open again' : 'Open settings'}</>}</Button>}
            </div>
          );
        })}
      </div>
      <p className="muted-note">For the rows that open System Settings, find <b>Kinelight</b> in the list and switch it on. If Kinelight isn’t listed under Local Network yet, connect to a node once and macOS will ask.</p>
      <div className="button-row"><Button onClick={close}><ShieldCheck size={14} />Done</Button></div>
    </Modal>
  );
}
