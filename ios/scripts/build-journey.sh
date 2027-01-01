#!/bin/bash
# Bundles the web's journey rules and pixel art for the app
# (ios/journey/entry.ts → ios/PatternChess/Resources/journey.js, committed).
set -euo pipefail
cd "$(dirname "$0")/../.."
"${ESBUILD:-node_modules/.bin/esbuild}" ios/journey/entry.ts --bundle --minify --format=iife --global-name=PCJourney \
  --target=safari16 --outfile=ios/PatternChess/Resources/journey.js
