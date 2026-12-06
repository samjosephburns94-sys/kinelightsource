/** Saving the whole show to a file, and opening one — from the Shows screen and Settings. */
import { normaliseShow } from './store';
import type { Programmer, ShowState } from './types';
import { inkFor, RO_NAMES, roColor, roItems, stepLabel, stepRun } from './runningOrder';

export function downloadShow(show: ShowState, prog: Programmer) {
  const name = (show.productions?.find((p) => p.id === show.activeProduction)?.name || show.shows.find((s) => s.id === show.activeShow)?.name || 'show');
  const d = new Date(), pad = (n: number) => String(n).padStart(2, '0');
  const blob = new Blob([JSON.stringify({ kinelight: 2, savedAt: d.toISOString(), show, programmer: prog }, null, 2)], { type: 'application/x-kinelight' }); // not application/json, so browsers don't add .json
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'show'}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.kinelight`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return a.download;
}

/** Ask for a .kinelight (or older .lumen.json) file and read it. Resolves with the show (and its programmer, if saved). */
export function pickShowFile(): Promise<{ show: ShowState; programmer?: Programmer; name: string } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.kinelight,.json,.lumen,application/json';
    input.onchange = async () => {
      const f = input.files?.[0]; if (!f) { resolve(null); return; }
      try { resolve(parseShowFile(await f.text(), f.name)); } catch (e) { reject(e); }
    };
    input.click();
  });
}

/** Read the text of a .kinelight file (or an older .lumen.json / backup). Throws if it isn't a show. */
export function parseShowFile(text: string, name: string): { show: ShowState; programmer?: Programmer; name: string } {
  try {
    const data = JSON.parse(text);
    const show = normaliseShow(data.show || data);
    if (!Array.isArray(show.fixtures)) throw new Error('not a show');
    return { show, programmer: data.programmer?.levels ? data.programmer : undefined, name };
  } catch { throw new Error(`${name} isn't a Kinelight show file`); }
}

/** A printable cue sheet: every act, piece and cue with fades and notes, opened in a new window to print or save as PDF. */
export function printCueSheet(show: ShowState, cues: import('./types').Cue[]) {
  const prod = show.productions?.find((p) => p.id === show.activeProduction) || show.productions?.[0];
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  // Fade up / down, with their delays when split.
  const fades = (c: import('./types').Cue) => { const up = `${c.fade} s`; return c.fadeDown != null && c.fadeDown !== c.fade ? `↑${up} ↓${c.fadeDown} s` : c.fade ? up : 'snap'; };
  const delays = (c: import('./types').Cue) => { const d = c.delay || 0, o = c.delayOut ?? d; return d || o ? (o !== d ? `↑${d} s ↓${o} s` : `${d} s`) : ''; };
  const cueRow = (c: import('./types').Cue) => `<tr><td class="n">${esc(c.number)}</td><td>${esc(c.name)}</td><td>${esc(delays(c))}</td><td>${esc(fades(c))}</td><td>${c.follow != null ? 'auto ' + esc(c.follow) + ' s' : 'GO'}</td><td class="note">${esc(c.note)}</td></tr>`;
  const stepRow = (lx: import('./types').LxChange) => { const col = roColor(show, lx.kind);
    return `<tr class="step"><td class="n"><span class="tag" style="background:${col};color:${inkFor(col)}">${esc(RO_NAMES[lx.kind].split(' ')[0].toUpperCase())}</span></td><td colspan="4">${esc(stepLabel(show, lx))}<small>${esc(stepRun(prod!, show, lx))}</small></td><td class="note">${lx.kind === 'house' || lx.kind === 'wait' ? '' : esc(lx.note && lx.media ? lx.media.name : '')}</td></tr>`; };
  const head = '<table><thead><tr><th>Cue</th><th>Name</th><th>Delay</th><th>Fade</th><th>Next</th><th>Note</th></tr></thead><tbody>';
  const parts: string[] = []; let open = false;
  const openT = () => { if (!open) { parts.push(head); open = true; } };
  const closeT = () => { if (open) { parts.push('</tbody></table>'); open = false; } };
  for (const it of roItems(prod, cues)) {
    if (it.t === 'cue') { openT(); parts.push(cueRow(it.cue)); continue; }
    if (it.t === 'step') { openT(); parts.push(stepRow(it.lx)); continue; }
    closeT();
    if (it.t === 'gap') parts.push(`<h2 class="gap">${esc(it.text)}${it.mins ? ` <span>${it.mins} min</span>` : ''}</h2>`);
    else if (it.t === 'act') parts.push(`<h2>${esc(it.text)}</h2>`);
    else if (it.t === 'loose') parts.push(`<h2>${esc(it.text)}</h2>`);
    else if (it.t === 'piece') { const t = prod?.acts.flatMap((a) => a.tracks).find((x) => x.id === it.id); parts.push(`<h3>${esc(it.text)}${it.duration ? ` <span>${mmss(it.duration)}</span>` : ''}${t?.autoplay ? ' <span>· track plays with the first cue</span>' : ''}${t?.autoNext != null ? ` <span>· follow: next ${t.autoNext} s after the track ends</span>` : ''}</h3>`); if (!cues.some((c) => c.trackId === it.id)) parts.push('<p class="none">No cues</p>'); }
  }
  closeT();
  const nSteps = (prod?.lx || []).length;
  const body = parts.join('') || '<p class="none">Nothing in the running order yet</p>';
  const w = window.open('', '_blank'); if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(prod?.name || 'Show')} — cue sheet</title><style>
    body{font:13px/1.4 -apple-system,system-ui,sans-serif;color:#111;margin:28px}h1{margin:0 0 2px;font-size:22px}.meta{color:#666;margin-bottom:18px}
    h2{font-size:15px;margin:22px 0 6px;padding-bottom:4px;border-bottom:2px solid #111}h3{font-size:13px;margin:14px 0 4px}h3 span{color:#777;font-weight:400}
    table{width:100%;border-collapse:collapse;margin-bottom:6px}th,td{text-align:left;padding:5px 6px;border-bottom:1px solid #ddd;vertical-align:top}th{font-size:11px;color:#555;text-transform:uppercase;letter-spacing:.05em}
    td.n{font-family:ui-monospace,monospace;font-weight:700;width:58px}td.note{color:#8a4b00}.none{color:#999}tr.step td{background:#fafafa}tr.step small{display:block;color:#666;font-size:11px}.tag{display:inline-block;padding:1px 6px;border-radius:4px;font:700 9.5px system-ui;letter-spacing:.05em}h2.gap{border-bottom-style:dashed}h2 span{color:#777;font-weight:400}@media print{body{margin:12mm}}
  </style></head><body><h1>${esc(prod?.name || 'Show')}</h1><div class="meta">Cue sheet · ${cues.length} cues${nSteps ? ` · ${nSteps} steps` : ''} · printed ${new Date().toLocaleString()}</div>${body}<script>setTimeout(()=>print(),300)</script></body></html>`);
  w.document.close();
  return true;
}
