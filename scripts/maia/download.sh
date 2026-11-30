#!/usr/bin/env bash
# Downloads the Maia-1 nets (CSSLab/maia-chess, GPL-3.0) into the gitignored
# data/maia/weights/. They feed scripts/maia/convert.sh (web ONNX) and the
# iOS bundle (lc0 reads the .pb.gz directly).
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p data/maia/weights
BASE="https://raw.githubusercontent.com/CSSLab/maia-chess/master"
for elo in 1100 1200 1300 1400 1500 1600 1700 1800 1900; do
  out="data/maia/weights/maia-$elo.pb.gz"
  [ -s "$out" ] || curl -sfL -o "$out" "$BASE/maia_weights/maia-$elo.pb.gz"
done
[ -s data/maia/LICENSE.txt ] || curl -sfL -o data/maia/LICENSE.txt "$BASE/LICENSE"
ls -la data/maia/weights
# The iOS app runs Core ML builds of the same nets: after convert.sh, run
#   python3.12 scripts/maia/to_coreml.py
# (writes ios/PatternChess/Bots/Weights/maia-<elo>.mlpackage, gitignored).
