import { apc, emptyLayout, readLayout, type ApcLayout } from './apc';
import { copyToFolder, readShowFile } from './diskStore';

/** Where the APC layout is kept in the show folder (the one chosen on Disk). */
export const APC_DIR = 'Controllers', APC_FILE = 'APC layout.json', APC_REL = `${APC_DIR}/${APC_FILE}`;

const body = (pad = '') => JSON.stringify({ kinelightApcLayout: 1, savedAt: new Date().toISOString(), layout: apc.layout }, null, 1) + pad;

/** Save the whole layout into the show folder; if there is no show folder (or the bridge is off), as a download. */
export async function saveApcLayout(): Promise<string> {
  try {
    // (The folder leaves a file alone when one the same size is there: a space on the end makes it a different size.)
    for (let pad = ''; pad.length < 4; pad += ' ') { const r = await copyToFolder(APC_DIR, APC_FILE, new Blob([body(pad)], { type: 'application/json' })); if (!r.skipped) return `APC layout saved in the show folder: ${APC_REL}`; }
    return 'Couldn’t save the APC layout into the show folder';
  } catch {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body()], { type: 'application/json' })); a.download = APC_FILE; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return 'No show folder to save into — the APC layout was downloaded as a file instead (choose a show folder on Disk to keep it there)';
  }
}

const pickFile = () => new Promise<File | null>((resolve) => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = () => resolve(i.files?.[0] || null); i.click(); });

/** Load the whole layout: from the show folder, or (when it isn't there) from a file you pick. */
export async function loadApcLayout(fromFile = false): Promise<{ ok: boolean; say: string }> {
  let found: ApcLayout | null = null, where = '';
  if (!fromFile) { try { found = readLayout((await readShowFile(APC_REL)).data); where = `the show folder (${APC_REL})`; } catch { /* not there */ } }
  if (!found) {
    const f = await pickFile(); if (!f) return { ok: false, say: fromFile ? '' : 'No APC layout saved in the show folder yet' };
    try { found = readLayout(JSON.parse(await f.text())); where = f.name; } catch { found = null; }
    if (!found) return { ok: false, say: 'That file isn’t an APC layout' };
  }
  const layout = found; apc.setLayout(() => layout);
  return { ok: true, say: `APC layout loaded from ${where}` };
}

export const clearApcLayout = () => apc.setLayout(() => emptyLayout());
