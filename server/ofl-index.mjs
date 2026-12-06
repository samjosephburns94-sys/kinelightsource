// Builds Kinelight's fixture index from an Open Fixture Library checkout.
// Each mode gets its exact channel order, home values and a role per channel,
// so patched fixtures know which channel is dimmer, red, pan, pan fine, etc.
//
// Standalone use:  node server/ofl-index.mjs <path-to-open-fixture-library> [output.json]
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
export { profileFromOfl } from './ofl-profile.mjs';

import { profileFromOfl } from './ofl-profile.mjs';

export async function buildOflIndex(oflDirectory) {
  const makers = JSON.parse(await fs.readFile(join(oflDirectory, 'fixtures/manufacturers.json'), 'utf8'));
  const profiles = [];
  for (const manufacturerKey of await fs.readdir(join(oflDirectory, 'fixtures'))) {
    const folder = join(oflDirectory, 'fixtures', manufacturerKey);
    let stat; try { stat = await fs.stat(folder); } catch { continue; }
    if (!stat.isDirectory()) continue;
    for (const file of await fs.readdir(folder)) {
      if (!file.endsWith('.json')) continue;
      try {
        const value = JSON.parse(await fs.readFile(join(folder, file), 'utf8'));
        if (!value.name || !value.modes) continue;
        profiles.push(profileFromOfl(value, manufacturerKey, file.slice(0, -5), makers[manufacturerKey]?.name));
      } catch { /* skip malformed profile */ }
    }
  }
  profiles.sort((a, b) => a.manufacturer.localeCompare(b.manufacturer) || a.name.localeCompare(b.name));
  return profiles;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [source, output] = process.argv.slice(2);
  if (!source) { console.error('Usage: node server/ofl-index.mjs <open-fixture-library> [output.json]'); process.exit(1); }
  const profiles = await buildOflIndex(source);
  const json = JSON.stringify(profiles);
  if (output) await fs.writeFile(output, json); else process.stdout.write(json);
  console.error(`${profiles.length} profiles indexed`);
}
