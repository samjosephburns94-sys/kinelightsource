'use client';
/**
 * The account & licence, as the bridge sees it (it keeps the token and checks the signed file — see server/licence.mjs).
 * `licence.can('tracking')` is the one check for paid extras. Core show control is never locked, and a licence
 * problem never stops the lights.
 */
export type LicenceStatus = {
  site: string; machine: string; machineName: string; role: Role; linked: boolean; valid: boolean;
  features: string[]; plan: string | null; user: string | null; output: boolean;
  refreshBy: string | null; expires: string | null; issued: string | null; stale: boolean; locked: boolean; expired: boolean;
  lastRefresh: number | null; problem: string; pending: boolean;
  /** Set on the website (Admin → Sign-in in the app): this Mac must be signed in to a live subscription. */
  requireSignIn?: boolean; policyMessage?: string;
  /** The subscription and both Macs, as the website last described them (display only — the signed file decides). */
  account?: AccountInfo | null;
  /** The website's word on this Mac's licence: active · expired · revoked · removed · missing. */
  fileStatus?: string;
  /** After a main/backup swap from this Mac: the other Mac and its new role. */
  moved?: { name: string; role: Role } | null;
};
/** 'show' is the main Mac, 'edit' the backup (the names the website first used). */
export type Role = 'show' | 'edit';
export const roleLabel: Record<Role, string> = { show: 'Main Mac', edit: 'Backup Mac' };
export type MacInfo = { id: string; name: string; role: Role; thisMac: boolean; lastSeen: string | null };
export type AccountInfo = {
  plan: string; status: 'active' | 'ended' | 'off'; renews: boolean; ends: string | null; started: string | null;
  paidBy: string; code: string; portal: string | null; slots: { show: number; edit: number }; macs: MacInfo[];
};
/** Each open Kinelight checks in every 30 s, so a Mac seen in the last two minutes is online. */
export const isOnline = (m: MacInfo) => !!m.lastSeen && Date.now() - Date.parse(m.lastSeen) < 120000;
/** Every switchable feature the website knows about (plans decide which are on). Same words as the website. */
export const featureNames: Record<string, string> = {
  core: 'Control & patching', busk: 'Busk', timecode: 'Shows & timeline', pyro: 'Pyro & SFX', phone_remote: 'iPad & phone remote',
  video_wall: 'Second screens & video', network: 'Art-Net & sACN network', tracking: 'Camera tracking', ai_help: 'AI looks',
  rig_motion: 'Moving rig', house: 'House lights', backup: 'Main + Backup', backup_auto: 'Automatic take-over', venues: 'Venues & disk',
  beats: 'Beat finding', spotify: 'Spotify house music',
};
export const featureText: Record<string, string> = {
  core: 'Control page, groups, looks, stage & 3D, 670 fixture profiles, one Art-Net or sACN output, the APC mini and MIDI controllers.',
  busk: 'The busk page: effect windows, masters and the busk fader.',
  timecode: 'Acts, pieces and cues on the music, timeline lanes and live REC.',
  pyro: 'Arm and fire, switch packs, haze and smoke on a level.',
  phone_remote: 'Control, Busk and Stage on the iPad; Run, Faders, Cues and Focus on the phone.',
  video_wall: 'Stage or cue list on extra screens, and the back-wall video on a display.',
  network: 'As many nodes as you need, Find nodes, the live network monitor and OSC.',
  tracking: 'Follow dancers from a camera or a rehearsal video.',
  ai_help: 'Describe a look in your own words and Kinelight builds it.',
  rig_motion: 'Bars on hoists that rise, fall and rake from looks, cues and effects.',
  house: 'House light zones, presets and house steps in the running order.',
  backup: 'A second Mac running the same show in step, ready to take over.',
  backup_auto: 'The backup takes over by itself when the main Mac stops or loses a node.',
  venues: 'Save each room’s rig as a venue, and the show disk.',
  beats: 'Analyse track: the detailed waveform and every beat, with tempo sections.',
  spotify: 'House music from Spotify, with fades, in the running order.',
};
/**
 * The plan split (kinelight-new-features-by-plan): these parts used to come with another switch. Until the website's
 * licence says it knows the split (`plans_v4` in its features), each one follows the switch it used to sit under, so
 * nothing locks for anyone before the website is ready. After it, `beats` and `spotify` follow Shows & timeline.
 */
export const SPLIT_MARK = 'plans_v4';
const before: Record<string, string> = { rig_motion: 'core', house: 'core', backup: 'core', backup_auto: 'core', venues: 'core', beats: 'core', spotify: 'core' };
const after: Record<string, string> = { beats: 'timecode', spotify: 'timecode' };
/** Which plan a part comes with first (for the lock panel). */
export const featurePlan: Record<string, string> = { backup_auto: 'Kinelight Venue', venues: 'Kinelight Venue', tracking: 'Kinelight Venue' };
export const planOf = (feature: string) => featurePlan[feature] || 'Kinelight Pro';
const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;

class LicenceStore {
  status: LicenceStatus | null = null;
  error = '';
  version = 0;
  private listeners = new Set<() => void>();
  private timer = 0;
  subscribe = (fn: () => void) => { this.listeners.add(fn); if (this.listeners.size === 1) this.start(); return () => { this.listeners.delete(fn); }; };
  private emit() { this.version++; this.listeners.forEach((f) => f()); }
  private start() { void this.load(); }
  private schedule() { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.load(), this.status?.pending ? 2000 : 5000); }
  async req(path: string, body?: unknown): Promise<LicenceStatus | null> {
    try {
      const r = await fetch(`${bridge()}${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const v = (await r.json()) as LicenceStatus & { error?: string; status?: LicenceStatus };
      if (!r.ok) { this.error = v?.error || 'Something went wrong'; if (v?.status) this.status = v.status; this.emit(); return null; }
      this.status = v; this.error = ''; this.emit(); return v;
    } catch { this.error = 'The Kinelight bridge isn’t running'; this.emit(); return null; }
  }
  async load() { await this.req('/licence'); this.schedule(); }
  /** Open the website to sign in and link this Mac; the website sends the link back to the bridge. */
  async link(role: Role, name: string, site?: string) {
    try {
      const r = await fetch(`${bridge()}/licence/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, name, ...(site ? { site } : {}) }) });
      const v = (await r.json()) as { url?: string; error?: string };
      if (!r.ok || !v.url) { this.error = v?.error || 'Couldn’t start linking'; this.emit(); return; }
      window.open(v.url, '_blank');
      await this.load();
    } catch { this.error = 'The Kinelight bridge isn’t running'; this.emit(); }
  }
  pasteToken(token: string) { return this.req('/licence/token', { token }); }
  /**
   * Activation codes go in on the website (it needs your account's sign-in). Open the account page and check back
   * every few seconds for a while, so the new licence turns up here without doing anything else.
   */
  enterCode() {
    const s = this.status; if (!s) return;
    window.open(`${s.site}/account`, '_blank');
    let n = 0; const tick = () => { if (++n > 36) return; void this.refresh().then(() => { if (!(this.status?.valid && this.status.plan)) window.setTimeout(tick, 5000); }); };
    window.setTimeout(tick, 5000);
  }
  /** Open the Subscriptions page and keep checking for a while, so a new or renewed subscription turns up by itself. */
  renew() {
    this.open('/subscriptions');
    let n = 0; const tick = () => { if (++n > 36) return; void this.refresh().then(() => { if (!this.status?.valid) window.setTimeout(tick, 5000); }); };
    window.setTimeout(tick, 5000);
  }
  refresh() { return this.req('/licence/refresh', {}); }
  settings(p: { site?: string; role?: Role; name?: string }) { return this.req('/licence/settings', p); }
  /** Make this Mac the main or the backup — the website swaps it with the other Mac if needed. */
  setRole(role: Role) { return this.req('/licence/role', { role }); }
  /** Open a page of the account website (subscriptions, account, …). */
  open(path: string) { const s = this.status; if (s) window.open(`${s.site}${path}`, '_blank'); }
  unlink() { return this.req('/licence/unlink', {}); }
  /**
   * Is this part of Kinelight on for this Mac's plan? Control & patching always is. Paid extras need a live
   * subscription that includes them (Kinelight Pro has them all). Before the bridge has answered, nothing is locked.
   */
  can(feature: string): boolean {
    if (feature === 'core') return !this.isDemo(); const s = this.status; if (!s) return true;
    if (before[feature]) { const split = s.linked && s.valid && s.features.includes(SPLIT_MARK); if (!split) return this.can(before[feature]); if (after[feature]) return this.can(after[feature]); }
    if (!s.linked || !s.valid) return false; return s.features.includes(feature);
  }
  /**
   * A demo licence (given out on the website): just the Control page on the demo stage. Every other screen is
   * locked — `can('core')` is false — and the bridge sends nothing to the lights.
   */
  isDemo() { const s = this.status; return !!s && s.linked && s.valid && s.features.includes('demo'); }
  /** Feature ideas and problems from Kinelight → Account, sent to the website (Admin → Requests). */
  async sendFeedback(p: { kind: 'feature' | 'problem'; title: string; body: string }) {
    try {
      const r = await fetch(`${bridge()}/licence/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
      const v = (await r.json()) as { ok?: boolean; error?: string };
      return r.ok && v.ok ? { ok: true as const } : { ok: false as const, error: v.error || 'That didn’t send — try again' };
    } catch { return { ok: false as const, error: 'The Kinelight bridge isn’t running' }; }
  }
}
export const licence = typeof window === 'undefined' ? (null as unknown as LicenceStore) : new LicenceStore();
