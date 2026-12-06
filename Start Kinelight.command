#!/bin/bash
# Double-click to start (or restart) Kinelight: the DMX bridge, the app, and a browser tab.
# Close this window to stop everything.
cd "$(dirname "$0")"
# Kinelight always runs at http://localhost:3001 — the browser keeps your show for that address, so it must not change.
PORT=3001

# Use the newest Node.js on this Mac (the app needs Node 20.19 or later). Look where Terminal finds it, in nvm,
# Homebrew and /usr/local, and pick the highest version.
# The usual places first (fast); only if none is there, ask the login shells (slow — they load your whole profile).
best=""; bestv=0
pick() {
  for n in "$@"; do
    [ -x "$n" ] || continue
    v=$("$n" -p 'const [a,b,c]=process.versions.node.split(".").map(Number); a*10000+b*100+c' 2>/dev/null) || continue
    if [ "$v" -gt "$bestv" ]; then best="$n"; bestv=$v; fi
  done
}
pick $HOME/.nvm/versions/node/*/bin/node $HOME/.volta/bin/node $HOME/.fnm/aliases/default/bin/node /opt/homebrew/bin/node /usr/local/bin/node
[ -z "$best" ] && pick "$(/bin/zsh -lic 'command -v node' 2>/dev/null | tail -1)" "$(/bin/bash -lc 'command -v node' 2>/dev/null | tail -1)"
if [ -z "$best" ]; then echo "Node.js isn't installed — get the LTS version from nodejs.org, then double-click this again."; read -n1; exit 1; fi
if [ "$bestv" -lt 201900 ]; then echo "Node.js $("$best" -v) is too old — install the LTS version from nodejs.org, then double-click this again."; read -n1; exit 1; fi
export PATH="$(dirname "$best"):$PATH"
echo "Using Node.js $(node -v) ($best)"

# Restart: stop a Kinelight that's already running — the app (whatever port it's on) and the bridge on 8787.
lock=".vinext/dev/lock.json"
if [ -f "$lock" ]; then
  old=$(sed -n 's/.*"pid": *\([0-9]*\).*/\1/p' "$lock" | head -1)
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then echo "Stopping the Kinelight that's already running (process ${old})…"; kill "$old" 2>/dev/null; sleep 2; kill -9 "$old" 2>/dev/null; fi
  rm -f "$lock"
fi
here="$(pwd -P)"
for port in 3000 3001 3002 3003 8787; do
  for pid in $(lsof -ti tcp:${port} -sTCP:LISTEN 2>/dev/null); do
    # Only stop it if it's Kinelight (running from this folder) — never someone else's app on that port.
    dir=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
    case "$dir" in "$here"*) echo "Stopping the old Kinelight on port ${port}…"; kill "$pid" 2>/dev/null; sleep 1; kill -9 "$pid" 2>/dev/null ;; esac
  done
done

[ -d node_modules ] || npm install
echo "Starting the Kinelight bridge…"
npm run bridge &
BRIDGE=$!
trap 'kill $BRIDGE 2>/dev/null' EXIT
# Open the browser as soon as Kinelight answers (not after a fixed wait).
# Kinelight opens in a window of its own (no tabs or address bar), using Chrome's app mode with your normal Chrome
# profile, so your show, the Stream Deck and everything else carry on as before. Without Chrome: the default browser.
openKinelight() {
  if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args --app="http://localhost:${PORT}" --new-window
  else
    open "http://localhost:${PORT}"
  fi
}
( for i in $(seq 1 120); do curl -s -o /dev/null --max-time 1 "http://localhost:${PORT}" && break; sleep 0.5; done; openKinelight ) &
echo "Starting Kinelight…"
npm run dev -- --port ${PORT} --strictPort
