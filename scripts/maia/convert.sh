#!/usr/bin/env bash
# Converts the downloaded Maia nets (scripts/maia/download.sh) to ONNX for the
# web bots (public/maia/maia-<elo>.onnx, served immutable). Needs lc0
# (`brew install lc0`). Input: /input/planes [N,112,8,8] float32; output:
# /output/policy [N,1858] logits in lc0's policy order.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p public/maia
for elo in 1100 1200 1300 1400 1500 1600 1700 1900; do
  lc0 leela2onnx --input="data/maia/weights/maia-$elo.pb.gz" --output="public/maia/maia-$elo.onnx" \
    --onnx-opset=17 --onnx-data-type=f32 >/dev/null
done
ls -la public/maia
