#!/usr/bin/env python3
"""
mp3_to_m4b.py - Convert MP3 audiobooks into M4B (AAC/MP4) audiobook files.

WHAT IT DOES
------------
  * Point it at a FOLDER containing one or more chapter MP3 files that make
    up a single audiobook (e.g. "... - 001.mp3", "... - 002.mp3", ...) and
    it concatenates them, in natural order, into ONE .m4b file with a
    chapter marker per source MP3.
  * Point it at a single MP3 FILE and it converts just that file into its
    own standalone .m4b (no folder scan, nothing else is touched).
  * Cover art is embedded automatically: it prefers an image file sitting
    next to the MP3s (cover.jpg, folder.jpg, *.png, ...) and falls back to
    whatever picture is already embedded in the source MP3's ID3 tags.
  * Book metadata (title, author/artist, album, genre, date, long
    description) is copied from the source MP3 ID3 tags, with sensible
    fallbacks derived from the folder/file name. If the source "comment"
    tag contains "Narrated by <name>.", the narrator is extracted and
    stored in the composer tag (read as "Narrator" by most audiobook apps).
  * Audio is re-encoded to AAC-LC (the standard, most compatible M4B codec).
    Bitrate defaults to 64 kbps for mono sources / 96 kbps for stereo
    sources (typical "best practice" for spoken word), and can be
    overridden with --bitrate.
  * The .m4b is written into an "m4b" subfolder created next to the source
    file(s) (name customizable with --outdir). ORIGINAL MP3 FILES (AND ANY
    OTHER FILES) ARE NEVER MODIFIED OR DELETED.

REQUIREMENTS
------------
  * Python 3.8+
  * ffmpeg / ffprobe on PATH (https://ffmpeg.org) - no other third-party
    Python packages are required.

USAGE
-----
  # Merge every *.mp3 in a folder into one chaptered audiobook:
  python3 mp3_to_m4b.py "/path/to/Book Folder"

  # Convert a single MP3 file into its own .m4b:
  python3 mp3_to_m4b.py "/path/to/Book Folder/Book Part 1.mp3"

  # Convert several folders/files in one invocation:
  python3 mp3_to_m4b.py "/path/to/Book A" "/path/to/Book B/Chapter 1.mp3"

  # Override bitrate, output subfolder name, or force overwrite/dry-run:
  python3 mp3_to_m4b.py --bitrate 96k "/path/to/Book Folder"
  python3 mp3_to_m4b.py --outdir converted "/path/to/Book Folder"
  python3 mp3_to_m4b.py --overwrite "/path/to/Book Folder"
  python3 mp3_to_m4b.py --dry-run "/path/to/Book Folder"

  # Real examples used to validate this script:
  python3 mp3_to_m4b.py \
    "/Volumes/share/Pierce Brown - Morning Star Book III of the Red Rising Trilogy (Unabridged)/Pierce Brown - Morning Star Book III of the Red Rising Trilogy (Unabridged) Part 1-2"
  python3 mp3_to_m4b.py \
    "/Volumes/share/Red Rising (Unabridged) by Pierce Brown/Red Rising (Unabridged) Part 1 Pierce Brown.mp3"
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

FFMPEG = "ffmpeg"
FFPROBE = "ffprobe"


def check_tools():
    missing = [t for t in (FFMPEG, FFPROBE) if shutil.which(t) is None]
    if missing:
        sys.exit(
            f"error: required tool(s) not found on PATH: {', '.join(missing)}. "
            "Install ffmpeg (https://ffmpeg.org) and try again."
        )


def natural_sort_key(path: Path):
    """Sort '...- 2.mp3' before '...- 10.mp3' instead of lexicographically."""
    return [
        int(tok) if tok.isdigit() else tok.lower()
        for tok in re.split(r"(\d+)", path.name)
    ]


def sanitize_filename(name: str) -> str:
    name = re.sub(r'[<>:"/\\|?*]', "", name).strip().strip(".")
    return name or "audiobook"


def ffprobe_json(path: Path) -> dict:
    out = subprocess.run(
        [
            FFPROBE, "-v", "quiet", "-print_format", "json",
            "-show_format", "-show_streams", str(path),
        ],
        capture_output=True, text=True, check=True,
    )
    return json.loads(out.stdout)


def get_format_tags(probe: dict) -> dict:
    tags = probe.get("format", {}).get("tags", {}) or {}
    # ffprobe tag keys are case-sensitive as found in the file; normalize.
    return {k.lower(): v for k, v in tags.items()}


def get_duration_seconds(probe: dict) -> float:
    return float(probe.get("format", {}).get("duration", 0.0))


def get_video_stream(probe: dict):
    for s in probe.get("streams", []):
        if s.get("codec_type") == "video":
            return s
    return None


COVER_NAME_HINTS = ("cover", "folder", "front", "artwork", "album")
IMAGE_EXTS = (".jpg", ".jpeg", ".png")


def find_external_cover(directory: Path):
    """Look for a standalone cover image sitting next to the MP3s."""
    candidates = [p for p in directory.iterdir() if p.suffix.lower() in IMAGE_EXTS]
    if not candidates:
        return None
    for hint in COVER_NAME_HINTS:
        for c in candidates:
            if hint in c.stem.lower():
                return c
    return sorted(candidates)[0]


def extract_embedded_cover(mp3_path: Path, tmp_dir: Path):
    """Pull the attached-picture stream (if any) out of an MP3 into a temp file."""
    probe = ffprobe_json(mp3_path)
    video = get_video_stream(probe)
    if video is None:
        return None
    ext = ".png" if video.get("codec_name") == "png" else ".jpg"
    out_path = tmp_dir / f"embedded_cover{ext}"
    subprocess.run(
        [FFMPEG, "-y", "-v", "error", "-i", str(mp3_path),
         "-an", "-c:v", "copy", str(out_path)],
        check=True,
    )
    return out_path if out_path.exists() else None


NARRATOR_RE = re.compile(r"narrated by\s+([^.]+)\.", re.IGNORECASE)


def extract_narrator(comment: str):
    if not comment:
        return None
    m = NARRATOR_RE.search(comment)
    return m.group(1).strip() if m else None


def esc_ffmeta(value: str) -> str:
    """Escape a value for use in an FFMETADATA1 file (see ffmpeg-formats(1))."""
    value = str(value)
    for ch in ("\\", "=", ";", "#", "\n"):
        value = value.replace(ch, "\\" + ch)
    return value


def write_ffmetadata(path: Path, tags: dict, chapters: list):
    """chapters: list of (start_ms, end_ms, title)."""
    lines = [";FFMETADATA1"]
    for key, value in tags.items():
        if value:
            lines.append(f"{key}={esc_ffmeta(value)}")
    for start_ms, end_ms, title in chapters:
        lines.append("")
        lines.append("[CHAPTER]")
        lines.append("TIMEBASE=1/1000")
        lines.append(f"START={int(start_ms)}")
        lines.append(f"END={int(end_ms)}")
        lines.append(f"title={esc_ffmeta(title)}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_concat_list(path: Path, mp3_files: list):
    lines = []
    for f in mp3_files:
        escaped = str(f.resolve()).replace("'", "'\\''")
        lines.append(f"file '{escaped}'")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def determine_book_title(directory: Path, tags_list: list) -> str:
    titles = {t.get("title") for t in tags_list if t.get("title")}
    if len(titles) == 1:
        return next(iter(titles))
    return directory.name


def determine_chapter_titles(mp3_files: list, tags_list: list) -> list:
    titles = [t.get("title") for t in tags_list]
    if all(titles) and len(set(titles)) == len(mp3_files):
        return titles
    return [f"Chapter {i + 1:02d}" for i in range(len(mp3_files))]


def default_bitrate_for(channels: int) -> str:
    return "64k" if channels <= 1 else "96k"



def build_book_tags(title, artist, tags0, narrator):
    book_tags = {
        "title": title,
        "album": title,
        "artist": artist,
        "album_artist": artist,
        "genre": tags0.get("genre") or "Audiobook",
    }
    if tags0.get("date"):
        book_tags["date"] = tags0["date"]
    if tags0.get("comment"):
        book_tags["description"] = tags0["comment"]
        book_tags["comment"] = tags0["comment"]
    if narrator:
        book_tags["composer"] = narrator
    return book_tags


def run_ffmpeg(cmd: list, dry_run: bool):
    print("  $ " + " ".join(f'"{c}"' if " " in c else c for c in cmd))
    if dry_run:
        return
    subprocess.run(cmd, check=True)


def resolve_cover(mp3_files: list, directory: Path, tmp_dir: Path):
    cover = find_external_cover(directory)
    if cover:
        return cover
    return extract_embedded_cover(mp3_files[0], tmp_dir)


def convert(mp3_files: list, directory: Path, out_path: Path, args, tmp_dir: Path):
    probes = [ffprobe_json(f) for f in mp3_files]
    tags_list = [get_format_tags(p) for p in probes]
    durations = [get_duration_seconds(p) for p in probes]
    channels = probes[0]["streams"][0].get("channels", 1) if probes[0].get("streams") else 1

    title = determine_book_title(directory, tags_list)
    artist = tags_list[0].get("artist", "Unknown")
    narrator = extract_narrator(tags_list[0].get("comment"))
    book_tags = build_book_tags(title, artist, tags_list[0], narrator)

    chapter_titles = determine_chapter_titles(mp3_files, tags_list)
    chapters = []
    cursor_ms = 0.0
    for dur, ch_title in zip(durations, chapter_titles):
        end_ms = cursor_ms + dur * 1000.0
        chapters.append((cursor_ms, end_ms, ch_title))
        cursor_ms = end_ms

    metadata_path = tmp_dir / "metadata.txt"
    write_ffmetadata(metadata_path, book_tags, chapters)

    cover = resolve_cover(mp3_files, directory, tmp_dir)
    bitrate = args.bitrate or default_bitrate_for(channels)

    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "warning", "-stats"]
    if len(mp3_files) == 1:
        cmd += ["-i", str(mp3_files[0])]
    else:
        concat_path = tmp_dir / "concat.txt"
        write_concat_list(concat_path, mp3_files)
        cmd += ["-f", "concat", "-safe", "0", "-i", str(concat_path)]
    audio_input_idx = 0
    next_idx = 1
    if cover:
        cmd += ["-i", str(cover)]
        cover_idx = next_idx
        next_idx += 1
    cmd += ["-i", str(metadata_path)]
    meta_idx = next_idx

    cmd += ["-map", f"{audio_input_idx}:a", "-map_metadata", str(meta_idx)]
    if cover:
        cmd += ["-map", f"{cover_idx}:v", "-c:v", "mjpeg",
                "-disposition:v:0", "attached_pic",
                "-metadata:s:v:0", "title=Album cover",
                "-metadata:s:v:0", "comment=Cover (front)"]
    cmd += ["-c:a", "aac", "-b:a", bitrate, "-ac", str(channels)]
    cmd += ["-movflags", "+faststart", "-f", "mp4", str(out_path)]

    print(f"-> {out_path}")
    run_ffmpeg(cmd, args.dry_run)


def process_directory(directory: Path, args):
    mp3_files = sorted(directory.glob("*.mp3"), key=natural_sort_key)
    if not mp3_files:
        print(f"skip: no *.mp3 files found in {directory}")
        return
    out_dir = directory / args.outdir
    # Multi-file merges are named after the source folder (not the MP3 tags),
    # so the output file matches whatever the audiobook folder was called.
    out_path = out_dir / f"{sanitize_filename(directory.name)}.m4b"
    if out_path.exists() and not args.overwrite:
        print(f"skip: {out_path} already exists (use --overwrite to replace)")
        return
    if not args.dry_run:
        out_dir.mkdir(parents=True, exist_ok=True)
    print(f"Merging {len(mp3_files)} mp3 file(s) from: {directory}")
    with tempfile.TemporaryDirectory(prefix="mp3_to_m4b_") as tmp:
        convert(mp3_files, directory, out_path, args, Path(tmp))


def process_file(mp3_path: Path, args):
    directory = mp3_path.parent
    out_dir = directory / args.outdir
    # Single-file conversions are named after the source MP3 (not its tags),
    # so the output file matches the original filename.
    out_path = out_dir / f"{sanitize_filename(mp3_path.stem)}.m4b"
    if out_path.exists() and not args.overwrite:
        print(f"skip: {out_path} already exists (use --overwrite to replace)")
        return
    if not args.dry_run:
        out_dir.mkdir(parents=True, exist_ok=True)
    print(f"Converting single file: {mp3_path}")
    with tempfile.TemporaryDirectory(prefix="mp3_to_m4b_") as tmp:
        convert([mp3_path], directory, out_path, args, Path(tmp))


def main():
    parser = argparse.ArgumentParser(
        description="Convert MP3 audiobook(s) to chaptered M4B files.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("paths", nargs="+",
                         help="One or more MP3 files or folders of MP3 files.")
    parser.add_argument("--bitrate", default=None,
                         help="AAC bitrate, e.g. 64k / 96k (default: auto by channel count).")
    parser.add_argument("--outdir", default="m4b",
                         help="Output subfolder name created next to the source (default: m4b).")
    parser.add_argument("--overwrite", action="store_true",
                         help="Overwrite an existing output .m4b instead of skipping it.")
    parser.add_argument("--dry-run", action="store_true",
                         help="Print the planned ffmpeg command(s) without running them.")
    args = parser.parse_args()

    check_tools()

    for raw in args.paths:
        p = Path(raw).expanduser()
        if not p.exists():
            print(f"skip: path does not exist: {p}")
            continue
        try:
            if p.is_dir():
                process_directory(p, args)
            elif p.is_file() and p.suffix.lower() == ".mp3":
                process_file(p, args)
            else:
                print(f"skip: not a directory or .mp3 file: {p}")
        except subprocess.CalledProcessError as exc:
            print(f"error: ffmpeg/ffprobe failed for {p}: {exc}")


if __name__ == "__main__":
    main()
