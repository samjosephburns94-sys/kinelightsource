'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Megaphone, Pencil, Play, Plus, Square, Trash2, Upload, Volume2 } from 'lucide-react';
import { calls, DUCK_DEFAULT } from './calls';
import { useLumen } from './context';
import { dbWords, LevelCtl } from './LevelCtl';
import { mediaDuration, putMedia } from './media';
import { MediaPicker } from './MediaPage';
import { outputs } from './outputs';
import { ensureLevel, levelStore, TRIM_MAX_DB, TRIM_STEP_DB } from './trackLevel';
import type { Call, MediaRef, Production } from './types';
import { Button } from './ui';

const callName = (c: Call) => c.name || c.media.name.replace(/\.[^.]+$/, '');

/**
 * The soundboard (Shows, in the GO panel so it is always in reach): a button for each call — a recorded announcement
 * such as "this is your ten-minute call". Calls are added in Edit mode; in either mode a click fires one: everything
 * that is playing is turned down, the call plays, and the level comes back (calls.ts). A click on the call that is
 * playing stops it.
 *
 * Every call is brought to the same loudness when it is added (it is measured and levelled, as Media › Normalise
 * does), and the board has one volume for all of them. Both are saved in the show.
 */
export function CallBoard({ prod, edit, showMode }: { prod: Production; edit: (fn: (p: Production) => Production) => void; showMode?: boolean }) {
  const L = useLumen();
  const list = prod.calls || [];
  useSyncExternalStore(calls.subscribe, () => calls.version, () => 0);
  const playing = calls.now?.id ?? null;
  // The playing call's button fills as it plays.
  const [, tick] = useState(0);
  useEffect(() => { if (playing == null) return; const t = window.setInterval(() => tick((n) => n + 1), 100); return () => window.clearInterval(t); }, [playing]);

  const keep = Math.max(0, Math.min(100, prod.callsDuck ?? DUCK_DEFAULT));
  const fire = (c: Call) => {
    // (The button gives the keyboard straight back: the next Space must be GO, not this button again.)
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (calls.now?.id === c.id) { calls.stop(); return; }
    calls.play(c, { keep: keep / 100, boardDb: prod.callsLevel || 0, spotifyApp: L.show.spotifyApp || 'Spotify' }).catch(() => L.notify(`${callName(c)} couldn’t be played — its file may have gone. Choose it again in Edit mode.`));
  };

  // Adding calls: from Media, or straight from this Mac (several at once).
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState('');
  const fileIn = useRef<HTMLInputElement>(null);
  const add = (ref: MediaRef) => {
    edit((p) => ({ ...p, calls: [...(p.calls || []), { id: Date.now() + Math.floor(Math.random() * 1000), name: ref.name.replace(/\.[^.]+$/, ''), media: { mediaId: ref.mediaId, name: ref.name, duration: ref.duration, type: ref.type } }] }));
    // Every call at the same loudness: it is levelled like a normalised track (measured now, in the background).
    levelStore.save?.(ref.mediaId, { on: true });
    void ensureLevel(ref.mediaId).then(() => outputs.refreshLevel());
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setAdding(false);
    try {
      for (const file of Array.from(files)) {
        setBusy(`Storing ${file.name}…`);
        const mediaId = await putMedia(file);
        const duration = await mediaDuration(file, 'audio');
        add({ mediaId, name: file.name, duration, type: file.type });
      }
      L.notify(files.length === 1 ? `${files[0].name} is on the soundboard` : `${files.length} calls added to the soundboard`);
    } catch { L.notify('That file couldn’t be stored'); } finally { setBusy(''); }
  };
  const patch = (id: number, p: Partial<Call>) => edit((pr) => ({ ...pr, calls: (pr.calls || []).map((c) => (c.id === id ? { ...c, ...p } : c)) }));
  const remove = (c: Call) => { if (calls.now?.id === c.id) calls.stop(); edit((pr) => ({ ...pr, calls: (pr.calls || []).filter((x) => x.id !== c.id) })); L.notify(`${callName(c)} taken off the soundboard`); };
  const [open, setOpen] = useState<number | null>(null);

  // Show mode with no calls: nothing to show (they are added in Edit mode).
  if (showMode && !list.length) return null;
  return (
    <div className={'calls' + (showMode ? ' show' : '')} onPointerDown={(e) => e.stopPropagation()}>
      <span className="calls-title" title="The soundboard: recorded calls you can fire at any moment. Whatever is playing is turned down while a call plays, then comes back."><Megaphone size={13} />CALLS</span>
      <div className="calls-list">
        {list.map((c) => {
          const on = playing === c.id;
          if (!showMode && open === c.id) return (
            <span key={c.id} className="call-edit">
              <input autoFocus className="call-name" defaultValue={callName(c)} aria-label="The call's name" placeholder={c.media.name}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
                onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== callName(c)) patch(c.id, { name: v || undefined }); }} />
              <LevelCtl compact mediaId={c.media.mediaId} />
              <button className="mini-btn" onClick={() => fire(c)} title={on ? 'Stop' : 'Hear it (everything else is turned down, as in the show)'} aria-label={on ? 'Stop' : 'Play'}>{on ? <Square size={11} /> : <Play size={11} />}</button>
              <button className="mini-btn danger" onClick={() => remove(c)} title="Take this call off the soundboard" aria-label={`Remove ${callName(c)}`}><Trash2 size={11} /></button>
              <button className="link-btn" onClick={() => setOpen(null)}>Done</button>
            </span>
          );
          return (
            <span key={c.id} className={'call' + (on ? ' on' : '')} style={on ? ({ '--call-p': `${calls.progress * 100}%` } as React.CSSProperties) : undefined}>
              <button className="call-go" onClick={() => fire(c)} title={on ? 'Playing — click to stop it' : `Play ${callName(c)}: whatever is playing is turned down, then comes back`}>{on ? <Square size={12} /> : <Play size={12} />}<b>{callName(c)}</b></button>
              {!showMode && <button className="call-pen" onClick={() => setOpen(c.id)} title="Rename it, set its own level, or take it off" aria-label={`Change ${callName(c)}`}><Pencil size={11} /></button>}
            </span>
          );
        })}
        {!showMode && <button className="call-add" onClick={() => setAdding(true)} disabled={!!busy} title="Add a recorded call (a sound file) to the soundboard"><Plus size={13} />{busy || (list.length ? 'Add a call' : 'Add a call — a recording you can fire at any time')}</button>}
      </div>
      {/* (The board's volume and "rest down to" appear once there is a call to use them on.) */}
      {list.length > 0 && <BoardLevel value={prod.callsLevel || 0} save={(v) => edit((p) => ({ ...p, callsLevel: v || undefined }))} />}
      {!showMode && list.length > 0 && <label className="calls-duck" title="While a call plays, everything else — the piece, sound clips, videos and Spotify — is turned down to this much of its level, then brought back">Rest down to<input type="number" min={0} max={100} step={5} value={keep} onChange={(e) => edit((p) => ({ ...p, callsDuck: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))} />%</label>}
      <input ref={fileIn} hidden type="file" accept="audio/*" multiple onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
      {adding && <MediaPicker slot="audio" title="Choose the recording for this call" onClose={() => setAdding(false)}
        onPick={(item) => { add(item.ref); if (item.kind === 'new') L.setShow((s) => ({ ...s, mediaLibrary: (s.mediaLibrary || []).filter((m) => m.mediaId !== item.id) })); setAdding(false); L.notify(`${item.ref.name} is on the soundboard`); }}
        extra={<Button size="sm" variant="outline" onClick={() => fileIn.current?.click()}><Upload size={13} />Upload from this Mac</Button>} />}
    </div>
  );
}

/** The soundboard's own volume: one slider for every call (0 = each call at its levelled loudness). */
function BoardLevel({ value, save }: { value: number; save: (v: number) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const waiting = useRef<{ timer: number; v: number } | null>(null);
  const v = drag ?? value;
  // The board's volume is heard at once (on a call that is playing) and saved when the slider is let go.
  useEffect(() => { calls.boardDb = v; outputs.refreshLevel(); }, [v]);
  const flush = () => { const w = waiting.current; if (!w) return; window.clearTimeout(w.timer); waiting.current = null; if (Math.abs(w.v - value) < 1e-6) setDrag(null); else save(w.v); };
  const move = (to: number, now = false) => {
    const next = Math.max(-TRIM_MAX_DB, Math.min(TRIM_MAX_DB, Math.round(to / TRIM_STEP_DB) * TRIM_STEP_DB)) || 0;
    setDrag(next);
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = { v: next, timer: window.setTimeout(flush, 350) };
    if (now) flush();
  };
  useEffect(() => { if (drag != null && !waiting.current && Math.abs(value - drag) < 1e-6) setDrag(null); }, [value, drag]);
  const frac = (db: number) => (db + TRIM_MAX_DB) / (2 * TRIM_MAX_DB);
  return (
    <span className={'lvl compact calls-level' + (v ? ' set' : '')} title={`The soundboard's volume: ${dbWords(v)} on every call. Left is quieter, right is louder. Double-click for 0. Saved with the show.`}
      onDoubleClick={(e) => { e.preventDefault(); move(0, true); }}>
      <Volume2 size={12} aria-hidden />
      <input type="range" min={-TRIM_MAX_DB} max={TRIM_MAX_DB} step={TRIM_STEP_DB} value={v} aria-label="Soundboard volume, in dB" aria-valuetext={dbWords(v)}
        style={{ '--lvl': frac(v), '--lvl-clean': 2 } as React.CSSProperties}
        onChange={(e) => move(Number(e.target.value))} onPointerUp={(e) => { flush(); e.currentTarget.blur(); }} onKeyUp={flush} onBlur={flush} />
      <b>{dbWords(v)}</b>
    </span>
  );
}
