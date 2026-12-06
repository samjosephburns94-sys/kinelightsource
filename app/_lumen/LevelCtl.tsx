'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { useLumen } from './context';
import { outputs } from './outputs';
import { autoDb, cleanDb, isMeasured, pastClean, setLiveTrim, TRIM_MAX_DB, TRIM_STEP_DB, UNMEASURED, type TrackLevel } from './trackLevel';

/** "+3 dB", "−4.5 dB", "0 dB". */
export const dbWords = (v: number) => (Math.abs(v) < 0.05 ? '0 dB' : `${v > 0 ? '+' : '−'}${String(Math.round(Math.abs(v) * 10) / 10)} dB`);

/**
 * A sound's own level in the show: a slider with 0 in the middle — the file as it is — quieter to the left, louder to
 * the right. It is there on everything in Shows that plays a file (pieces, sound clips, videos with sound) and on
 * Media, so every one of them can be matched to the others by ear.
 *
 * The level belongs to the file and is saved in the show (trackLevels, the same place Normalise keeps its switch), so
 * the same file plays at the same level wherever it is used. It is heard at once while the slider is dragged, and
 * saved when it is let go. Double-click puts it back to 0.
 */
export function LevelCtl({ mediaId, compact }: { mediaId: string; compact?: boolean }) {
  const L = useLumen();
  const lv = L.show.trackLevels?.[mediaId];
  const saved = lv?.trim || 0;
  // While it is being dragged: where it is (heard straight away), and the save that is waiting for it to stop.
  const [drag, setDrag] = useState<number | null>(null);
  const waiting = useRef<{ timer: number; trim: number } | null>(null);
  const v = drag ?? saved;

  const setShow = L.setShow;
  const save = useCallback((trim: number) => setShow((s) => {
    const all = { ...(s.trackLevels || {}) }, cur = all[mediaId];
    const next: TrackLevel = { ...(cur ?? UNMEASURED) };
    if (trim) next.trim = trim; else delete next.trim;
    // Back at 0 on a file that was never measured or levelled: nothing left worth keeping about it.
    if (!next.trim && !next.on && !(next.peak > 0)) { if (!cur) return s; delete all[mediaId]; } else all[mediaId] = next;
    return { ...s, trackLevels: all };
  }), [setShow, mediaId]);
  const flush = () => {
    const w = waiting.current; if (!w) return;
    window.clearTimeout(w.timer); waiting.current = null;
    // (Let go where it started: there is nothing to save, and the slider goes back to following the show.)
    if (Math.abs(w.trim - saved) < 1e-6) { setDrag(null); setLiveTrim(mediaId, null); } else save(w.trim);
  };
  const move = (to: number, now = false) => {
    const trim = Math.max(-TRIM_MAX_DB, Math.min(TRIM_MAX_DB, Math.round(to / TRIM_STEP_DB) * TRIM_STEP_DB)) || 0;
    setDrag(trim); setLiveTrim(mediaId, trim); outputs.refreshLevel();
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = { trim, timer: window.setTimeout(flush, 350) };
    if (now) flush();
  };
  // Saved: the show has it now, so the slider follows the show again. Whatever is loaded picks up any change to this
  // file's level (from here, from another slider for the same file, or from Media) straight away.
  useEffect(() => {
    if (drag != null && !waiting.current && Math.abs(saved - drag) < 1e-6) { setDrag(null); setLiveTrim(mediaId, null); }
    outputs.refreshLevel();
  }, [saved, drag, mediaId, lv?.on, lv?.peak, lv?.rmsDb]);
  // Taken off the page mid-drag: what it had got to is kept.
  useEffect(() => () => {
    const w = waiting.current;
    if (w) { window.clearTimeout(w.timer); waiting.current = null; save(w.trim); }
    setLiveTrim(mediaId, null);
  }, [mediaId, save]);

  const shown: TrackLevel | undefined = drag != null ? { ...(lv ?? UNMEASURED), trim: drag } : lv;
  // How much louder this file can go before its loudest moment is at full (known once it has been measured).
  const room = isMeasured(lv) ? Math.max(0, cleanDb(lv)! - autoDb(lv)) : null;
  const limited = isMeasured(lv) && pastClean(shown);
  // Where a level sits along the slider (0 = far left, 1 = far right).
  const frac = (db: number) => (Math.max(-TRIM_MAX_DB, Math.min(TRIM_MAX_DB, db)) + TRIM_MAX_DB) / (2 * TRIM_MAX_DB);
  const title = limited
    ? `${dbWords(v)} — louder than this file can go cleanly (its loudest moments are already ${room! < 0.3 ? 'at full' : `within ${room!.toFixed(1)} dB of full`}). Those moments are held just under full so it won't crackle; the further you push it, the more squashed it sounds. Double-click for 0.`
    : `This sound's level in the show: ${dbWords(v)}. 0 is the file as it is${lv?.on ? ' after Normalise' : ''}; left is quieter, right is louder. Double-click for 0. Saved with the show.`;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <span className={'lvl' + (compact ? ' compact' : '') + (v ? ' set' : '') + (limited ? ' limited' : '')} title={title}
      // Inside a piece's heading a click would open or close the piece; inside a line it would start a drag.
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }} onPointerDown={stop} onMouseDown={stop} onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }} draggable={false}
      onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); move(0, true); }}>
      <Volume2 size={12} aria-hidden />
      <input type="range" min={-TRIM_MAX_DB} max={TRIM_MAX_DB} step={TRIM_STEP_DB} value={v} aria-label="Level, in dB" aria-valuetext={dbWords(v)}
        // (--lvl-clean: where "louder than the file can go cleanly" starts, shown tinted; off the end when that isn't known or isn't in reach.)
        style={{ '--lvl': frac(v), '--lvl-clean': room != null && room < TRIM_MAX_DB ? frac(room) : 2 } as React.CSSProperties}
        // (Let go with the mouse, the slider gives the keyboard back: Space must be GO again, not stuck on a slider.)
        onChange={(e) => move(Number(e.target.value))} onPointerUp={(e) => { flush(); e.currentTarget.blur(); }} onKeyUp={flush} onBlur={flush} />
      <b>{dbWords(v)}</b>{limited && <em>limited</em>}
    </span>
  );
}
