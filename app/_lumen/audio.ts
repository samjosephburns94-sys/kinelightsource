// Microphone / line-in beat follower shared by the top-bar tempo and the Settings screen.
import { everyFrame } from './frames';

/** Where the BPM comes from: auto = the playing track if it has a BPM, otherwise the microphone. */
export type TempoSource = 'auto' | 'mic' | 'track' | 'manual';
export const tempoSources: [TempoSource, string, string][] = [
  ['auto', 'Auto', 'The playing track sets the BPM; with no track playing, the microphone does'],
  ['mic', 'Mic', 'Always follow the microphone / audio input'],
  ['track', 'Track', 'Only tracks in the cue list set the BPM'],
  ['manual', 'Manual', 'Only tap and typed BPM'],
];

export type AudioSettings = {
  deviceId: string;
  source: TempoSource;
  /** How far the kick energy must jump above its average to count as a beat (1.2 = very sensitive, 2.5 = only big hits). */
  sensitivity: number;
  minBpm: number; maxBpm: number;
  /** Start listening as soon as Kinelight opens. */
  autoStart: boolean;
  /** Keep the BPM fixed; the mic only keeps the downbeat in phase. */
  lockBpm: boolean;
  /**
   * Lights timing against a playing track, in ms: + makes the lights later, − earlier. Sound reaches the room later
   * than the file's clock says (the sound output, more over Bluetooth / AirPlay) and lights take time too (the network,
   * the fixtures); this lines the two up. Set by ear and eye on Settings.
   */
  lightsLateMs: number;
};

export const defaultAudio: AudioSettings = { deviceId: '', source: 'auto', sensitivity: 1.6, minBpm: 80, maxBpm: 160, autoStart: false, lockBpm: false, lightsLateMs: 0 };
const KEY = 'lumen-audio';

export function loadAudioSettings(): AudioSettings {
  try { return { ...defaultAudio, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return defaultAudio; }
}
export function saveAudioSettings(s: AudioSettings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }

/** Bring a tempo into the allowed range by halving or doubling (so 70 → 140, 180 → 90 with an 80–160 range). */
export function foldBpm(bpm: number, min: number, max: number) {
  let b = bpm;
  for (let i = 0; i < 4 && b < min; i++) b *= 2;
  for (let i = 0; i < 4 && b > max; i++) b /= 2;
  return b;
}

type Listener = () => void;

export class BeatFollower {
  settings: AudioSettings = defaultAudio;
  listening = false;
  /** 0..1 input level for meters. */
  level = 0;
  /** Bass energy relative to its average, for the meter's beat marker. */
  flux = 0;
  lastBeat = 0;
  onBeat: (time: number) => void = () => {};
  private stopFn: (() => void) | null = null;
  private listeners = new Set<Listener>();

  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((fn) => fn()); }

  async devices(): Promise<MediaDeviceInfo[]> {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch { return []; }
  }

  async start() {
    if (this.listening) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: this.settings.deviceId ? { exact: this.settings.deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const full = ctx.createAnalyser(); full.fftSize = 1024;
    const lowpass = ctx.createBiquadFilter(); lowpass.type = 'lowpass'; lowpass.frequency.value = 150;
    const bass = ctx.createAnalyser(); bass.fftSize = 1024;
    src.connect(full); src.connect(lowpass); lowpass.connect(bass);
    const a = new Float32Array(1024), b = new Float32Array(1024);
    let avg = 0;
    const loop = () => {
      full.getFloatTimeDomainData(a); bass.getFloatTimeDomainData(b);
      let peak = 0; for (const x of a) peak = Math.max(peak, Math.abs(x));
      let e = 0; for (const x of b) e += x * x; e /= b.length;
      this.level = this.level * 0.7 + Math.min(1, peak) * 0.3;
      this.flux = avg > 0 ? e / avg : 0;
      const now = performance.now();
      if (e > avg * this.settings.sensitivity && e > 1e-4 && now - this.lastBeat > 60000 / (this.settings.maxBpm * 1.1)) { this.lastBeat = now; this.onBeat(now); }
      avg = avg * 0.97 + e * 0.03;
    };
    // (Keeps listening for beats when Kinelight's window is covered or in the background.)
    const stopLoop = everyFrame(loop);
    this.stopFn = () => { stopLoop(); stream.getTracks().forEach((t) => t.stop()); ctx.close(); };
    this.listening = true;
    this.emit();
  }

  stop() {
    this.stopFn?.(); this.stopFn = null;
    this.listening = false; this.level = 0; this.flux = 0;
    this.emit();
  }

  async restart() { if (this.listening) { this.stop(); await this.start(); } }
}

export const follower = new BeatFollower();
