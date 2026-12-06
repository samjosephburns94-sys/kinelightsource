#!/bin/bash
# Publishes the Kinelight website in the "website" folder to https://kinelight.brnzy.co.uk.
# The live site deploys from github.com/samjosephburns94-sys/kinelight: this pushes the folder to its main branch and
# Vercel publishes it on its own. Double-click it.
cd "$(dirname "$0")" || exit 1
SRC="$PWD/website"
REPO="https://github.com/samjosephburns94-sys/kinelight.git"
WORK="$HOME/.kinelight-website-repo"
pause() { read -n1 -r -p "$1" _; echo; }
echo "Kinelight website → kinelight.brnzy.co.uk"
[ -d "$SRC" ] || { echo "No website folder next to this file."; pause "Press a key to close"; exit 1; }

pushed=0
if command -v git >/dev/null; then
  if [ ! -d "$WORK/.git" ]; then git clone "$REPO" "$WORK" || true; fi
  if [ -d "$WORK/.git" ] && (cd "$WORK" && git fetch origin && git checkout -q main && git reset -q --hard origin/main); then
    rsync -a --exclude .git --exclude node_modules --exclude .next --exclude .vercel "$SRC/" "$WORK/"
    cd "$WORK"
    git add -A
    if git diff --cached --quiet; then echo "Nothing new to publish."; pushed=1
    else
      git commit -q -m "Website: real app screenshots, three.js stage, features, pyro, pricing, FAQ, activate; app sign-in policy and Macs online" \
        && git push origin main && pushed=1
    fi
    cd - >/dev/null
  fi
fi

if [ "$pushed" = 1 ]; then
  echo "Pushed. Vercel is publishing it now — usually live in about a minute."
  open "https://kinelight.brnzy.co.uk"
else
  echo
  echo "This Mac couldn't push to GitHub (sign in with GitHub Desktop or 'gh auth login' to fix that)."
  read -r -p "Publish straight to the Vercel project instead? [y/N] " yn
  if [ "$yn" = "y" ] || [ "$yn" = "Y" ]; then
    cd "$SRC" && npx --yes vercel@64.7.0 deploy --prod --yes --scope brnzy --project kinelight \
      && echo "Live. Push these same files to GitHub main later, or the next push from the old code puts the old site back." \
      && open "https://kinelight.brnzy.co.uk"
  fi
fi
pause "Done. Press a key to close."
