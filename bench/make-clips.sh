#!/bin/bash
# Render bench clips: each spoken case with several macOS voices, padded with
# 0.4 s of room tone before and after (people press, then talk), as 16 kHz mono WAV.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p clips
VOICES=("Samantha" "Daniel" "Karen" "Rishi")
tmp=$(mktemp -d)
python3 -c "import json;[print(c['id']+'|'+c.get('say','')+'|'+c.get('noise','')) for c in json.load(open('cases.json'))]" |
while IFS='|' read -r id text noise; do
  if [ -n "$noise" ]; then
    out="clips/${id}__none.wav"
    [ -f "$out" ] && continue
    case "$noise" in
      silence) ffmpeg -loglevel error -y -f lavfi -i "anoisesrc=color=pink:amplitude=0.002:d=2.5" -ar 16000 -ac 1 "$out" ;;
      bursts) ffmpeg -loglevel error -y -f lavfi -i "anoisesrc=color=brown:amplitude=0.6:d=2.4" -af "volume='if(lt(mod(t,0.8),0.22),1,0.02)':eval=frame,lowpass=f=1800" -ar 16000 -ac 1 "$out" ;;
      hum) ffmpeg -loglevel error -y -f lavfi -i "sine=f=120:d=2.5" -f lavfi -i "anoisesrc=color=pink:amplitude=0.05:d=2.5" -filter_complex "[0]volume=0.2[a];[a][1]amix=inputs=2" -ar 16000 -ac 1 "$out" ;;
    esac
    continue
  fi
  for v in "${VOICES[@]}"; do
    out="clips/${id}__${v}.wav"
    [ -f "$out" ] && continue
    say -v "$v" -r 185 -o "$tmp/s.aiff" "$text"
    ffmpeg -loglevel error -y -i "$tmp/s.aiff" -f lavfi -i "anoisesrc=color=pink:amplitude=0.004" \
      -filter_complex "[0]aresample=16000,adelay=400,apad=pad_dur=0.4[v];[v][1]amix=inputs=2:duration=first:normalize=0" -ar 16000 -ac 1 "$out"
  done
done
rm -rf "$tmp"
ls clips | wc -l
