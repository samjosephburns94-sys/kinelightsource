/**
 * The limiter a turned-up sound plays through once it is louder than its file can go cleanly (see `pastClean` in
 * trackLevel.ts). Music is usually delivered with its loudest moments already at full, so there is no room left to
 * simply turn it up: past that point the loudest moments are held just under full, and everything under them still
 * comes up. The sound gets louder without crackling — and more squashed the further it is pushed.
 *
 * A sound that isn't turned up that far never goes through it.
 */
/** Where it starts to hold the sound back (dB under full). */
export const LIMIT_AT_DB = -2;
/** How hard: every 20 dB over comes out as 1. */
const RATIO = 20;

/**
 * The browser's compressor turns everything up by a fixed amount to make up for what it takes off (it works that
 * amount out from the settings above). That is taken straight back off, so anything under the threshold leaves at
 * exactly the level it arrived.
 */
export const limiterMakeupDb = () => 0.6 * -(LIMIT_AT_DB - LIMIT_AT_DB / RATIO);

/** Build one: sound goes in at `input` and comes out of `output`. */
export function makeLimiter(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode } {
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = LIMIT_AT_DB; c.knee.value = 0; c.ratio.value = RATIO;
  // Quick to catch a loud moment (the compressor looks a few thousandths of a second ahead, so it is already there
  // when the moment arrives), and quick enough to let go that the music after it doesn't dip.
  c.attack.value = 0.001; c.release.value = 0.15;
  const back = ctx.createGain(); back.gain.value = Math.pow(10, -limiterMakeupDb() / 20);
  c.connect(back);
  return { input: c, output: back };
}
