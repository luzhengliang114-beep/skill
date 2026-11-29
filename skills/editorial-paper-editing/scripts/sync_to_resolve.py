#!/usr/bin/env python3
"""
Import & frame-align 4K video and/or WAV audio onto the active DaVinci Resolve timeline.
Automatically refreshes existing clips via ReplaceClip when --replace is passed.

Usage:
  RESOLVE_SCRIPT_API="/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting" \
  RESOLVE_SCRIPT_LIB="/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/Libraries/Fusion/fusionscript.so" \
  PYTHONPATH="$PYTHONPATH:/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting/Modules/" \
  /opt/homebrew/bin/python3 sync_to_resolve.py \
    --video /path/to/clip_4K.mp4 --vtrack 2 \
    --audio /path/to/clip_SFX_v2.wav --atrack 2 \
    --frame 18417 --bin "AI_动画素材"
"""
import argparse
import os
import sys
import DaVinciResolveScript as dvr


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--video", help="Absolute path to 4K mp4 video")
    parser.add_argument("--audio", help="Absolute path to wav audio (use versioned filename like _v2.wav on updates)")
    parser.add_argument("--vtrack", type=int, default=2, help="Video track index (default: 2)")
    parser.add_argument("--atrack", type=int, default=2, help="Audio track index (default: 2)")
    parser.add_argument("--frame", type=int, required=True, help="Timeline record start frame (30fps)")
    parser.add_argument("--bin", default="AI_动画素材", help="Target Media Pool bin name")
    parser.add_argument("--replace-video", action="store_true", help="Refresh existing video clip at same path via ReplaceClip")
    args = parser.parse_args()

    resolve = dvr.scriptapp("Resolve")
    if not resolve:
        print("ERROR: DaVinci Resolve is not running or scripting API is unavailable.", file=sys.stderr)
        sys.exit(1)

    proj = resolve.GetProjectManager().GetCurrentProject()
    mp = proj.GetMediaPool()
    tl = proj.GetCurrentTimeline()

    root = mp.GetRootFolder()
    target_bin = next((sub for sub in root.GetSubFolderList() if sub.GetName() == args.bin), None)
    if not target_bin:
        target_bin = mp.AddSubFolder(root, args.bin)
    mp.SetCurrentFolder(target_bin)

    if args.video and args.replace_video:
        v_base = os.path.basename(args.video)
        refreshed = False
        for item in tl.GetItemListInTrack("video", args.vtrack) or []:
            if item.GetName() == v_base:
                mpi = item.GetMediaPoolItem()
                if mpi and mpi.ReplaceClip(args.video):
                    print(f"Replaced V{args.vtrack} clip: {v_base}")
                    refreshed = True
        if refreshed and not args.audio:
            return

    paths = [p for p in [args.video, args.audio] if p]
    if not paths:
        print("Nothing to import.")
        return

    imported = mp.ImportMedia(paths) or []
    if args.video and not args.replace_video:
        v_item = next((c for c in imported if c.GetName() == os.path.basename(args.video)), None)
        if v_item:
            res = mp.AppendToTimeline([{
                "mediaPoolItem": v_item,
                "trackIndex": args.vtrack,
                "recordFrame": args.frame,
                "mediaType": 1,
            }])
            print(f"Placed Video on V{args.vtrack} @ frame {args.frame}: {bool(res)}")

    if args.audio:
        a_item = next((c for c in imported if c.GetName() == os.path.basename(args.audio)), None)
        if a_item:
            res = mp.AppendToTimeline([{
                "mediaPoolItem": a_item,
                "trackIndex": args.atrack,
                "recordFrame": args.frame,
                "mediaType": 2,
            }])
            print(f"Placed Audio on A{args.atrack} @ frame {args.frame}: {bool(res)}")


if __name__ == "__main__":
    main()
