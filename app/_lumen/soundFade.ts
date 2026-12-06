/**
 * How far a sound fade has taken each playing sound: 1 = not faded, 0 = silent.
 *
 * Kept apart from the sound's own level (its slider in Shows and Media) and from the Sound output's Level, so the
 * three multiply: a sound turned down by its slider and then faded "to 100%" comes back to the level it is set to,
 * not to full. Fade steps, "…then stop", Panic and the clips' own fade-outs all move this — never the player's
 * volume directly (outputs.ts turns the three into that).
 */
const levels = new WeakMap<HTMLMediaElement, number>();
export const faded = {
  /** Where a fade has this sound (1 if none has touched it). */
  of(el: HTMLMediaElement): number { return levels.get(el) ?? 1; },
  /** Move it. */
  set(el: HTMLMediaElement, v: number) {
    const f = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
    levels.set(el, f);
    // (With nothing looking after the sound output, the fade is simply the player's volume.)
    if (this.onChange) this.onChange(el); else el.volume = f;
  },
  /** Told when one moves (outputs.ts puts it on the player's volume). */
  onChange: null as ((el: HTMLMediaElement) => void) | null,
};
