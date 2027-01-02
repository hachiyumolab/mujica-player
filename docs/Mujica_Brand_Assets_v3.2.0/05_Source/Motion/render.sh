#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p frames build
node animate.mjs
ffmpeg -loglevel error -y -framerate 20 -i frames/%03d.png -pix_fmt yuv420p -crf 15 -movflags +faststart build/Mujica_Drawing.mp4
for i in {0..6}; do node film.mjs "$i"; done
for i in {0..6}; do echo "file 'part$i.mp4'"; done > parts
ffmpeg -loglevel error -y -f concat -safe 0 -i parts -i chapters.txt -map_metadata 1 -map_chapters 1 -c copy -movflags faststart build/Mujica_Construction_2x_Edit.mp4
