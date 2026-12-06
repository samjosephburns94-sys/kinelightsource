#!/bin/bash
# Double-click to build Kinelight.app and the .dmg installer into the release folder.
cd "$(dirname "$0")"
if bash packaging/build-mac.sh; then
  open release
  echo; echo "Finished — the .dmg is in the release folder. You can close this window."
else
  echo; echo "The build stopped with an error (details in release/build.log)."
fi
read -n1 -r -p "Press any key to close."
