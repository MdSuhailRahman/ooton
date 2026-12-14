#!/bin/zsh
set -eu
cd -- "${0:A:h}"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
mkdir -p release
if [[ ! -f node_modules/playwright/package.json ]]; then npm ci; fi
if [[ -d node_modules/.test-browsers ]]; then export PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.test-browsers"; else npx playwright install chromium-headless-shell; fi
if [[ ! -f dist/index.html ]]; then npm run build; fi
if [[ ! -f dist-pwa/index.html ]]; then npm run build:pwa; fi
set -o pipefail
{ npm test && npm run test:ui; } 2>&1 | tee release/verification.log
