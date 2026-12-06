'use client';
/**
 * Reading a fixture list out of a PDF (a patch sheet or instrument schedule from Lightwright, Vectorworks, Capture,
 * grandMA, Avolites…). PDFs don't hold tables, just words at positions, so this rebuilds the table: words on the same
 * line become a row, the row that names the columns (Fixture / Type, Mode, Universe, Address…) sets where each column
 * sits, and every row below is split at those columns. The result is CSV text for the normal import check.
 * If there's no header row, each line is read on its own: a fixture number, the type, and a "universe.address".
 */

type Word = { s: string; x: number; x2: number; y: number; h: number };
type Cell = { s: string; x: number; x2: number };

/** Words that name a column in a patch sheet. */
const HEAD = /^(fixture|fixtures|fixture type|fixture name|type|inst(rument)?\.?( type)?|unit( type)?|model|profile|personality|make|manufacturer|brand|mode|dmx mode|universe|uni|line|address|dmx|dmx address|start address|addr|patch|dimmer|channel|chan|ch|fid|id|no\.?|#|unit ?#|fixture ?(#|no\.?|number|id)|user number|legend|label|name|purpose|position|location|footprint|channels|color|colour|gobo|focus|circuit)$/i;
const TYPEY = /fixture|type|model|profile|personality|inst/i;
const ADDRY = /address|addr|dmx|patch|dimmer/i;

let workerUrl = '';
async function wordsOf(data: ArrayBuffer): Promise<Word[][]> {
  const pdfjs = await import('pdfjs-dist');
  // The worker is loaded as text and started from memory: served as a file, the dev server rewrites it and it never starts.
  if (!workerUrl) { const src = (await import('pdfjs-dist/build/pdf.worker.min.mjs?raw')).default; workerUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); }
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const pages: Word[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    const words: Word[] = [];
    for (const it of tc.items as { str?: string; transform: number[]; width: number; height: number }[]) {
      const s = (it.str || '').replace(/\s+/g, ' ');
      if (!s.trim()) continue;
      const h = Math.abs(it.transform[3]) || it.height || 10;
      words.push({ s, x: it.transform[4], x2: it.transform[4] + it.width, y: it.transform[5], h });
    }
    pages.push(words);
  }
  return pages;
}

/** Words → lines (top to bottom) → cells (words close together joined). */
function linesOf(words: Word[]): Cell[][] {
  const sorted = [...words].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Word[][] = [];
  for (const w of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].y - w.y) <= Math.max(2, w.h * 0.45)) last.push(w); else lines.push([w]);
  }
  return lines.map((ws) => {
    ws.sort((a, b) => a.x - b.x);
    const cells: Cell[] = [];
    for (const w of ws) {
      const c = cells[cells.length - 1], gap = c ? w.x - c.x2 : Infinity;
      if (c && gap < w.h * 0.9) { c.s += (gap > w.h * 0.12 && !c.s.endsWith(' ') && !w.s.startsWith(' ') ? ' ' : '') + w.s; c.x2 = Math.max(c.x2, w.x2); }
      else cells.push({ s: w.s, x: w.x, x2: w.x2 });
    }
    return cells.map((c) => ({ ...c, s: c.s.trim() })).filter((c) => c.s);
  });
}

const isHeader = (cells: Cell[]) => {
  const named = cells.filter((c) => HEAD.test(c.s.replace(/[:.]$/, '').trim()));
  return named.length >= 2 && named.some((c) => TYPEY.test(c.s)) && named.some((c) => ADDRY.test(c.s));
};

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Split rows at the header's columns. */
function byColumns(lines: Cell[][], head: Cell[]): string[][] {
  const cols = head.map((c, i) => {
    const prev = head[i - 1], next = head[i + 1];
    return { from: prev ? (prev.x2 + c.x) / 2 : -Infinity, to: next ? (c.x2 + next.x) / 2 : Infinity };
  });
  const key = head.map((c) => c.s.toLowerCase()).join('|');
  const out: string[][] = [];
  for (const line of lines) {
    if (line.map((c) => c.s.toLowerCase()).join('|') === key) continue; // the header again on the next page
    const row = head.map(() => '');
    for (const c of line) {
      // A cell belongs to the column its left edge falls in; a right-aligned number to the one its middle falls in.
      const at = /^[\d.:/-]+$/.test(c.s) ? (c.x + c.x2) / 2 : c.x + 1;
      let k = cols.findIndex((b) => at >= b.from && at < b.to);
      if (k < 0) k = at < cols[0].to ? 0 : cols.length - 1;
      row[k] = row[k] ? `${row[k]} ${c.s}` : c.s;
    }
    if (row.filter(Boolean).length >= 2) out.push(row);
  }
  return out;
}

/** No header: one fixture a line — "101  Robe Spiider  Mode 1  2.001" (number, type, …, universe.address). */
function byPattern(lines: Cell[][]): string[][] {
  const out: string[][] = [];
  for (const cells of lines) {
    const text = cells.map((c) => c.s).join('  ');
    const m = text.match(/(?:^|\s)(\d{1,3})\s*[./:]\s*(\d{1,3})(?=\s|$)/);
    if (!m) continue;
    const address = Number(m[2]); if (!(address >= 1 && address <= 512)) continue;
    let rest = text.replace(m[0], ' ').trim();
    const fid = rest.match(/^(\d{1,5})\s+/);
    if (fid) rest = rest.slice(fid[0].length);
    const mode = rest.match(/\b(mode\s*\w+|\d+\s*(?:ch|chan|channel)s?\b|\d+-ch)/i);
    if (mode) rest = rest.replace(mode[0], ' ');
    const type = rest.replace(/\s{2,}.*/, '').trim() || rest.trim();
    if (!/[a-z]/i.test(type)) continue;
    out.push([fid?.[1] || '', type, mode?.[0] || '', m[1], String(address)]);
  }
  return out;
}

/** Reads a PDF patch sheet and gives back CSV text, or throws an Error saying why it couldn't. */
export async function pdfToPatchCsv(file: File): Promise<string> {
  const pages = await wordsOf(await file.arrayBuffer());
  if (!pages.some((p) => p.length)) throw new Error('This PDF has no text in it (it\'s probably a scan or a picture), so the fixtures can\'t be read. Export the patch from your plotting software as a PDF or CSV and try again.');
  const all: Cell[][] = pages.flatMap(linesOf);
  const hi = all.findIndex(isHeader);
  if (hi >= 0) {
    const head = all[hi];
    const rows = byColumns(all.slice(hi + 1), head);
    if (rows.length) return [head.map((c) => c.s), ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
  }
  const rows = byPattern(all);
  if (rows.length) return [['Fixture #', 'Fixture', 'Mode', 'Universe', 'Address'], ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
  throw new Error('Couldn\'t find a fixture list in this PDF — it needs a table with columns like Fixture (or Type), Mode, Universe and Address.');
}
