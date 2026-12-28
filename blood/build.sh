#!/bin/sh
# Rebuilds the two engines the tools page runs. Needs Blood 0.0.25, Clang 16+, wasm-ld and Node.
set -eu
cd "$(dirname "$0")"
blood check
blood test engine
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
for name in text log; do
  blood build "$name.run" --emit cdylib --target wasm32-unknown-unknown --opt z -o "$out/$name.wasm"
done
node embed.mjs "$out" ../tools
