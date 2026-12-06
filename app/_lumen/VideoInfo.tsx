'use client';
import { useEffect, useState } from 'react';
import { getMedia, mediaUrl } from './media';

/** What a video file is: picture size, frame rate, codec, data rate and whether it's HDR. Read from the file itself. */
export type VideoFacts = { width: number; height: number; duration: number; bytes: number; fps?: number; codec?: string; hdr?: 'HDR (PQ)' | 'HDR (HLG)' | 'Standard'; bits?: number };

const codecNames: Record<string, string> = { avc1: 'H.264', avc3: 'H.264', hvc1: 'H.265 (HEVC)', hev1: 'H.265 (HEVC)', av01: 'AV1', vp09: 'VP9', vp08: 'VP8', apch: 'ProRes 422 HQ', apcn: 'ProRes 422', apcs: 'ProRes 422 LT', apco: 'ProRes 422 Proxy', ap4h: 'ProRes 4444', ap4x: 'ProRes 4444 XQ', mp4v: 'MPEG-4', mjpa: 'Motion JPEG', jpeg: 'Motion JPEG', dvh1: 'Dolby Vision', dvhe: 'Dolby Vision' };

/** Look through the file's header (wherever it is: the first or last few MB) for the codec, colour and frame count. */
function scan(bytes: Uint8Array, out: Partial<VideoFacts> & { frames?: number }) {
  const at = (i: number) => String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
  const u32 = (i: number) => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
  const u16 = (i: number) => (bytes[i] << 8) | bytes[i + 1];
  for (let i = 4; i < bytes.length - 24; i++) {
    // 's' 't' — cheap first test before building a string.
    const c = bytes[i];
    if (c === 0x73 && bytes[i + 1] === 0x74) {
      const tag = at(i);
      if (tag === 'stsd' && !out.codec) { const fmt = at(i + 16); if (codecNames[fmt]) out.codec = codecNames[fmt]; }
      // The longest sample table is the picture's: its count is the number of frames.
      if (tag === 'stsz') { const n = u32(i + 12); if (n > (out.frames || 0) && n < 5e7 && out.codec) out.frames = Math.max(out.frames || 0, n); }
    } else if (c === 0x63 && bytes[i + 1] === 0x6f && at(i) === 'colr') {
      const kind = at(i + 4);
      if (kind === 'nclx' || kind === 'nclc') { const tr = u16(i + 10); out.hdr = tr === 16 ? 'HDR (PQ)' : tr === 18 ? 'HDR (HLG)' : 'Standard'; }
    } else if (c === 0x68 && bytes[i + 1] === 0x76 && at(i) === 'hvcC' && !out.bits) {
      const b = (bytes[i + 4 + 18] & 7) + 8; if (b >= 8 && b <= 12) out.bits = b;
    }
  }
}

const cache = new Map<string, Promise<VideoFacts | null>>();
export function videoFacts(mediaId: string): Promise<VideoFacts | null> {
  let p = cache.get(mediaId);
  if (!p) {
    p = (async () => {
      const blob = await getMedia(mediaId), url = await mediaUrl(mediaId);
      if (!blob || !url) return null;
      const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.src = url;
      const ok = await new Promise<boolean>((res) => { v.onloadedmetadata = () => res(true); v.onerror = () => res(false); setTimeout(() => res(false), 8000); });
      if (!ok || !v.videoWidth) return null;
      const facts: VideoFacts & { frames?: number } = { width: v.videoWidth, height: v.videoHeight, duration: v.duration, bytes: blob.size };
      v.removeAttribute('src'); v.load();
      const CH = 4 * 1024 * 1024;
      try {
        scan(new Uint8Array(await blob.slice(0, CH).arrayBuffer()), facts);
        if (blob.size > CH) scan(new Uint8Array(await blob.slice(Math.max(CH, blob.size - CH)).arrayBuffer()), facts);
      } catch { /* just the basics then */ }
      if (facts.frames && facts.duration > 0) { const f = facts.frames / facts.duration; if (f > 5 && f < 240) facts.fps = Math.round(f * 100) / 100; }
      delete facts.frames;
      return facts;
    })();
    cache.set(mediaId, p);
  }
  return p;
}

/** Anything about the file that could make it stutter or look wrong on the wall. */
export function videoWarnings(f: VideoFacts): string[] {
  const out: string[] = [], mbps = f.duration > 0 ? (f.bytes * 8) / f.duration / 1e6 : 0;
  if (f.width * f.height > 3840 * 2160) out.push('Bigger than 4K — it may stutter. Export it at the wall\'s own size.');
  if (mbps > 80) out.push(`${Math.round(mbps)} Mbps is heavy — 20–50 Mbps H.264 or H.265 plays more smoothly.`);
  if (f.fps && f.fps > 61) out.push(`${f.fps} frames a second is more than the output shows.`);
  if (f.hdr && f.hdr !== 'Standard') out.push('HDR file: the output is standard range, so the brightest parts are brought down to fit. Colours picked for the lights follow what you see.');
  if (f.codec?.startsWith('ProRes')) out.push('ProRes files are very large — fine on a fast disk, but H.264 / H.265 loads quicker.');
  return out;
}

export default function VideoInfo({ mediaId, compact }: { mediaId: string; compact?: boolean }) {
  const [got, setGot] = useState<{ id: string; f: VideoFacts | null } | null>(null);
  useEffect(() => { let live = true; videoFacts(mediaId).then((f) => { if (live) setGot({ id: mediaId, f }); }); return () => { live = false; }; }, [mediaId]);
  const f = got?.id === mediaId ? got.f : undefined;
  if (f === undefined) return <p className="muted-note video-info">Reading the video…</p>;
  if (!f) return <p className="muted-note video-info">This video&apos;s details can&apos;t be read.</p>;
  const mbps = f.duration > 0 ? (f.bytes * 8) / f.duration / 1e6 : 0, warns = videoWarnings(f);
  const cells: [string, string][] = [
    ['Size', `${f.width} × ${f.height}`],
    ['Frames', f.fps ? `${f.fps} fps` : '—'],
    ['Codec', f.codec || '—'],
    ['Data rate', mbps ? `${mbps >= 10 ? Math.round(mbps) : mbps.toFixed(1)} Mbps` : '—'],
    ['Range', f.hdr ? `${f.hdr}${f.bits ? ` · ${f.bits}-bit` : ''}` : f.bits ? `${f.bits}-bit` : 'Standard'],
    ['File', f.bytes > 1e9 ? `${(f.bytes / 1e9).toFixed(2)} GB` : `${Math.round(f.bytes / 1e6)} MB`],
  ];
  return (
    <div className={'video-info' + (compact ? ' compact' : '')}>
      <div className="video-info-cells">{cells.map(([k, v]) => <span key={k}><small>{k}</small><b>{v}</b></span>)}</div>
      {warns.length > 0 && <ul className="sfx-ev-warns">{warns.map((w) => <li key={w}>{w}</li>)}</ul>}
    </div>
  );
}
