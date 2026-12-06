#!/bin/bash
# Double-click to build Kinelight 0.5: the app and its .dmg installer, with the demo shows inside.
#
# WHERE THE SHOW FILES GO:  put every .kinelight file that should come with the app in
#     public/demos/
# (inside this Kinelight folder). Whatever is in there when you run this is bundled, and appears in the app under
# Settings › Demo shows. Take a file out of that folder and it is no longer shipped. Nothing else of yours is
# bundled: your Show folder, autosaves, media, venues and backups never go into the build.
cd "$(dirname "$0")"
VERSION="0.5.0"
# Names that must never appear in a release (add more, separated by |).
BANNED='haymarket|addict|FMP Show|samburns|sam-burns|Sam Burns|BRNZY'

best=""; bestv=0
for n in $HOME/.nvm/versions/node/*/bin/node /opt/homebrew/bin/node /usr/local/bin/node "$(/bin/zsh -lic 'command -v node' 2>/dev/null | tail -1)"; do
  [ -x "$n" ] || continue
  v=$("$n" -p 'const [a,b,c]=process.versions.node.split(".").map(Number); a*10000+b*100+c' 2>/dev/null) || continue
  if [ "$v" -gt "$bestv" ]; then best="$n"; bestv=$v; fi
done
[ -n "$best" ] || { echo "Node.js isn't installed — get the LTS version from nodejs.org."; read -n1 -r -p "Press any key to close."; exit 1; }
export PATH="$(dirname "$best"):$PATH"
stop() { echo; echo "STOPPED: $1"; read -n1 -r -p "Press any key to close."; exit 1; }

echo "== 1/4 The demo shows in public/demos"
mkdir -p public/demos
node - <<'JS' || stop "A file in public/demos isn't a Kinelight show, or names something it shouldn't."
const fs = require('fs'), dir = 'public/demos';
const banned = /haymarket|addict|FMP Show|samburns|sam-burns|Sam Burns|BRNZY/i;
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.kinelight')).sort();
if (!files.length) { console.error('No .kinelight files in public/demos'); process.exit(1); }
const old = (() => { try { return JSON.parse(fs.readFileSync(dir + '/demos.json', 'utf8')); } catch { return []; } })();
const list = [];
for (const file of files) {
  const text = fs.readFileSync(dir + '/' + file, 'utf8'), data = JSON.parse(text), show = data.show || data;
  if (!Array.isArray(show.fixtures)) { console.error(file + ' is not a show file'); process.exit(1); }
  const hit = text.match(banned); if (hit) { console.error(file + ' contains "' + hit[0] + '"'); process.exit(1); }
  const name = (show.shows || []).find((s) => s.id === show.activeShow)?.name || file.replace(/\.kinelight$/, '');
  const was = old.find((o) => o.file === file) || {};
  const lights = show.fixtures.filter((f) => f.kind !== 'sfx' && !(f.channelNames || []).includes('Height')).length;
  list.push({ name, file, description: was.description || '', lights, looks: (show.looks || []).length, buskPresets: (show.buskPresets || []).length });
  console.log('   ' + name.padEnd(22) + String(lights).padStart(4) + ' lights  ' + String((show.buskPresets || []).length).padStart(3) + ' busk presets   ' + file);
}
fs.writeFileSync(dir + '/demos.json', JSON.stringify(list, null, 2));
JS

echo "== 2/4 Version $VERSION"
node -e "const fs=require('fs'),p=JSON.parse(fs.readFileSync('package.json','utf8'));p.version='$VERSION';fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n')" || stop "Couldn't set the version."

echo "== 3/4 Building the app (a few minutes)"
bash packaging/build-mac.sh || stop "The build stopped with an error (details in release/build.log)."

echo "== 4/4 Checking nothing of yours is inside"
APP="release/Kinelight-darwin-${ARCH:-arm64}/Kinelight.app"
found=$(grep -rIlEi "$BANNED" "$APP/Contents/Resources/app/web" "$APP/Contents/Resources/app/server" 2>/dev/null | grep -v '/_next/\|fixture-index.json\|/gobos/' | head -20)
names=$(grep -rIlEi "$BANNED" "$APP/Contents/Resources/app/web/demos" 2>/dev/null)
if [ -n "$found$names" ]; then echo "$found"; echo "$names"; stop "These files in the app mention a name on the banned list. Don't release this .dmg."; fi
ls "$APP/Contents/Resources/app/web/demos"/*.kinelight >/dev/null 2>&1 || stop "The demo shows didn't make it into the app."
echo "   Clean. Demo shows inside: $(ls "$APP/Contents/Resources/app/web/demos"/*.kinelight | wc -l | tr -d ' ')"
open release
echo; echo "Finished — Kinelight-$VERSION-${ARCH:-arm64}.dmg is in the release folder. You can close this window."
read -n1 -r -p "Press any key to close."
