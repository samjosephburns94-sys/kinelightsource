#!/bin/bash
# Builds Kinelight.app and Kinelight-<version>-<arch>.dmg into showcontrol/release/.
# Run on a Mac:  bash packaging/build-mac.sh          (Apple Silicon, default)
#                ARCH=x64 bash packaging/build-mac.sh  (Intel Macs)
#                ARCH=universal bash packaging/build-mac.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd -P)"
ARCH="${ARCH:-arm64}"
ELECTRON_VERSION="43.7.1"
PACKAGER_VERSION="20.3.0"
NAME="Kinelight"
BUNDLE_ID="com.samburns.kinelight"
VERSION="$(node -p "require('./package.json').version" 2>/dev/null || echo 0.1.0)"
LOG="$ROOT/release/build.log"
mkdir -p release
exec > >(tee "$LOG") 2>&1

# Use the newest Node.js on this Mac (same search as Start Lumen.command).
best=""; bestv=0
for n in "$(/bin/zsh -lic 'command -v node' 2>/dev/null | tail -1)" $HOME/.nvm/versions/node/*/bin/node /opt/homebrew/bin/node /usr/local/bin/node; do
  [ -x "$n" ] || continue
  v=$("$n" -p 'const [a,b,c]=process.versions.node.split(".").map(Number); a*10000+b*100+c' 2>/dev/null) || continue
  if [ "$v" -gt "$bestv" ]; then best="$n"; bestv=$v; fi
done
[ -n "$best" ] || { echo "Node.js isn't installed — get the LTS version from nodejs.org."; exit 1; }
export PATH="$(dirname "$best"):$PATH"
echo "== Node $(node -v), building $NAME $VERSION for $ARCH"

echo "== 1/5 Building the web app as static files"
[ -d node_modules ] || npm install
rm -rf dist
KINELIGHT_EXPORT=1 npx vinext build
[ -f dist/client/index.html ] || { echo "Static build failed: dist/client/index.html missing"; exit 1; }

echo "== 2/5 Assembling the app"
STAGE="$ROOT/release/.stage"
rm -rf "$STAGE"; mkdir -p "$STAGE/server"
cp packaging/app/main.cjs packaging/app/preload.cjs "$STAGE/"
cp server/*.mjs server/remote.html server/ipad.html server/bottle.html server/ipad-icon.png "$STAGE/server/"
# App audio (Spotify and other apps out of chosen outputs): a small Mac helper, built here from packaging/apptap.
# It needs Apple's developer tools (once: xcode-select --install). Without them the app is built without App audio.
if xcrun --find clang >/dev/null 2>&1; then
  if xcrun clang -fobjc-arc -O2 -mmacosx-version-min=14.2 -arch arm64 -arch x86_64 -framework Foundation -framework AppKit -framework CoreAudio -framework AVFoundation \
       packaging/apptap/apptap.m -o "$STAGE/server/kinelight-apptap"; then
    codesign --force --sign - "$STAGE/server/kinelight-apptap" && echo "   App audio helper built"
  else
    echo "   !! The App audio helper didn't build (details above) — the app works, App audio will be missing"
  fi
else
  echo "   !! App audio left out: the Mac developer tools aren't installed. Open Terminal, run  xcode-select --install  once, then build again."
fi
printf '{ "type": "module" }\n' > "$STAGE/server/package.json"
rsync -a --exclude '.vite' --exclude '.assetsignore' --exclude '_headers' --exclude 'tracking/tests' --exclude '.DS_Store' dist/client/ "$STAGE/web/"
cat > "$STAGE/package.json" <<EOF
{ "name": "kinelight", "productName": "$NAME", "version": "$VERSION", "main": "main.cjs", "private": true }
EOF

echo "== 3/5 Packaging with Electron $ELECTRON_VERSION"
rm -rf "release/$NAME-darwin-$ARCH"
npx --yes "@electron/packager@$PACKAGER_VERSION" "$STAGE" "$NAME" \
  --platform=darwin --arch="$ARCH" --electron-version="$ELECTRON_VERSION" \
  --app-bundle-id="$BUNDLE_ID" --app-version="$VERSION" --app-category-type=public.app-category.entertainment \
  --icon=packaging/Kinelight.icns --extend-info=packaging/Info.extra.plist \
  --no-asar --out=release --overwrite
APP="release/$NAME-darwin-$ARCH/$NAME.app"

echo "== 4/5 Signing (ad-hoc)"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP" && echo "Signature OK"

echo "== 5/5 Making the disk image"
DMGROOT="release/.dmgroot"
rm -rf "$DMGROOT"; mkdir -p "$DMGROOT"
cp -R "$APP" "$DMGROOT/"
ln -s /Applications "$DMGROOT/Applications"
DMG="release/$NAME-$VERSION-$ARCH.dmg"
rm -f "$DMG"
hdiutil create -volname "$NAME" -srcfolder "$DMGROOT" -ov -format UDZO "$DMG"
rm -rf "$DMGROOT" "$STAGE"
echo "== Done: $ROOT/$DMG"
