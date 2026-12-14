#!/bin/zsh
# Double-click from Finder to build and open the Apple silicon development release.
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  print 'Install Node.js 22 or newer from nodejs.org, then open this file again.'
  exit 1
fi
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  print 'Ooton requires Node.js 22 or newer.'
  exit 1
fi
npm install --no-audit --no-fund
npm run package:mac
open "release/OOton.app"
