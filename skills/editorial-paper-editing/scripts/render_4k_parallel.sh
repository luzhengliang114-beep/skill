#!/usr/bin/env bash
# 4-way parallel native 4K (3840x2160, 30fps) HTML scene renderer
# Fixed: Explicitly waits ONLY for worker PIDs (never deadlocks on http.server!)
#
# Usage:
#   ./render_4k_parallel.sh <scene_dir> <html_filename> <duration_sec> <output_mp4> [port]

set -euo pipefail

SCENE_DIR="$1"
HTML_FILE="$2"
DURATION="$3"
OUTPUT_MP4="$4"
PORT="${5:-8791}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RENDERER="$SCRIPT_DIR/render_scene.mjs"
FPS=30
TOTAL_FRAMES=$(python3 -c "print(int(round(float('$DURATION') * $FPS)))")

TMP_DIR="$SCENE_DIR/.render_chunks_$$"
mkdir -p "$TMP_DIR"

# Start local HTTP server and guarantee cleanup on exit
(cd "$SCENE_DIR" && /opt/homebrew/bin/python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1) &
HTTP_PID=$!
cleanup() {
  kill "$HTTP_PID" 2>/dev/null || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT
sleep 1

URL="http://127.0.0.1:${PORT}/${HTML_FILE}"

# Split frames across 4 parallel workers
Q1=$(( TOTAL_FRAMES / 4 ))
Q2=$(( TOTAL_FRAMES / 2 ))
Q3=$(( TOTAL_FRAMES * 3 / 4 ))

node "$RENDERER" "$URL" "$TMP_DIR/p1.mp4" 1920 1080 "$FPS" "$DURATION" 9511 2 0 "$Q1" &
P1=$!
node "$RENDERER" "$URL" "$TMP_DIR/p2.mp4" 1920 1080 "$FPS" "$DURATION" 9512 2 "$Q1" "$Q2" &
P2=$!
node "$RENDERER" "$URL" "$TMP_DIR/p3.mp4" 1920 1080 "$FPS" "$DURATION" 9513 2 "$Q2" "$Q3" &
P3=$!
node "$RENDERER" "$URL" "$TMP_DIR/p4.mp4" 1920 1080 "$FPS" "$DURATION" 9514 2 "$Q3" "$TOTAL_FRAMES" &
P4=$!

# Wait ONLY for the 4 render workers (NEVER bare `wait`!)
wait "$P1" "$P2" "$P3" "$P4"

printf "file '%s'\nfile '%s'\nfile '%s'\nfile '%s'\n" \
  "$TMP_DIR/p1.mp4" "$TMP_DIR/p2.mp4" "$TMP_DIR/p3.mp4" "$TMP_DIR/p4.mp4" > "$TMP_DIR/list.txt"

mkdir -p "$(dirname "$OUTPUT_MP4")"
/opt/homebrew/bin/ffmpeg -y -f concat -safe 0 -i "$TMP_DIR/list.txt" -c copy "$OUTPUT_MP4" >/dev/null 2>&1

echo "RENDER_COMPLETE:" $(/opt/homebrew/bin/ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames,duration -of csv=p=0 "$OUTPUT_MP4")
