#!/bin/bash
# Downloads the two Stockfish 17 NNUE networks the iOS app's engine
# (chesskit-engine) loads at start-up into ios/PatternChess/Engine/ (gitignored:
# ~80 MB, too big for the repo). Run once before building the app.
# Networks: https://tests.stockfishchess.org/nns (CC0 / GPL-compatible, from the Stockfish project).
set -euo pipefail
cd "$(dirname "$0")/../.."
DIR=ios/PatternChess/Engine
mkdir -p "$DIR"
for net in nn-1111cefa1111.nnue nn-37f18f62d772.nnue; do
  if [ -s "$DIR/$net" ]; then echo "have $net"; continue; fi
  echo "fetching $net"
  curl -fL --retry 3 -o "$DIR/$net.part" "https://tests.stockfishchess.org/api/nn/$net"
  mv "$DIR/$net.part" "$DIR/$net"
done
# Stockfish names each network after the first 12 hex chars of its SHA-256.
for net in nn-1111cefa1111.nnue nn-37f18f62d772.nnue; do
  want=${net:3:12}
  got=$(shasum -a 256 "$DIR/$net" | cut -c1-12)
  [ "$want" = "$got" ] || { echo "checksum mismatch for $net ($got)"; exit 1; }
done
ls -lh "$DIR"
