#!/bin/sh
# Builds the program in the three forms that are used, into program/out:
#   test.so      mainnet USDC, no upper limit on charters: for the tests, which run the model beside it
#   devnet.so    devnet USDC, and otherwise the same as mainnet.so
#   mainnet.so   mainnet USDC, and no charter above 1,000 USDC or 10 SOL per window
set -e
cd "$(dirname "$0")"
mkdir -p out
one() {
  CARGO_TARGET_DIR="target/$1" cargo-build-sbf --arch v3 --sbf-out-dir "target/$1/deploy" $2 >"target/$1.log" 2>&1 || { cat "target/$1.log"; exit 1; }
  cp "target/$1/deploy/hutahut.so" "out/$1.so"
}
mkdir -p target
one test "" & a=$!
one devnet "--features devnet,low-limits" & b=$!
one mainnet "--features low-limits" & c=$!
wait $a; wait $b; wait $c
ls -l out/*.so
