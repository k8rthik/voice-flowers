#!/bin/sh
# Four minutes from each speaker's own headset in the AMI meeting corpus (CC BY 4.0), two at a time to be polite.
# usage: scripts/fetch-meetings.sh <folder>
set -eu
mkdir -p "$1"
for m in $(seq -f 'ES%ga' 2002 2016) $(seq -f 'IS%ga' 1000 1009) $(seq -f 'TS%ga' 3003 3012); do for s in 0 1 2 3; do echo "$m $s"; done; done |
xargs -P 2 -L 1 sh -c '
  out="$0/$1-$2.flac"; [ -s "$out" ] && exit 0
  curl -fsS --retry 6 --retry-delay 15 -r 7680044-15360043 "https://groups.inf.ed.ac.uk/ami/AMICorpusMirror/amicorpus/$1/audio/$1.Headset-$2.wav" |
    ffmpeg -y -v error -f s16le -ar 16000 -ac 1 -i - "$out" || rm -f "$out"' "$1"
