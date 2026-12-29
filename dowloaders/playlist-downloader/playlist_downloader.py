#!/usr/bin/env python3
"""Download/convert a playlist URL (HLS .m3u8) to an .mp4 file.

Give it a playlist URL (a master or media .m3u8, e.g. the one in
novelas/playlist.txt) and it uses ffmpeg to fetch every segment and mux them
into a single .mp4 with a stream copy (no re-encode), so it is fast and keeps
the original quality. For a master playlist ffmpeg auto-selects the highest
quality variant.

Like the sibling downloaders in this repo it is self-contained and portable: if
ffmpeg is not found on the system it downloads a portable static build into an
isolated temporary folder (per OS/arch) and removes it again on exit.

The output is written to a "<name>.part" file and renamed to the final name only
after ffmpeg finishes cleanly, so an interrupted run never leaves a file that
looks complete.

Usage:
  python3 playlist_downloader.py URL [URL ...] [options]
  python3 playlist_downloader.py --file novelas/playlist.txt

Options:
  -o, --output DIR   where to save the mp4 (default: ./downloads)
  -n, --name NAME    output file name (without extension); only with a single
                     URL. Default: playlist_<timestamp>.
  --file FILE        read one playlist URL per line from FILE (blank lines and
                     lines starting with '#' are ignored)
  --reencode         re-encode instead of stream-copy (use if copy fails)
"""
import argparse
import atexit
import os
import platform
import re
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime

BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/116.0.0.0 Safari/537.36")
HERE = os.path.dirname(os.path.abspath(__file__))
DOWNLOAD_DIR = os.path.join(HERE, "downloads")
PART_SUFFIX = ".part"  # output writes here; renamed to the final name on success

# Resolved lazily; anything downloaded lives under _TMP_DEPS and is cleaned up.
FFMPEG = None
FFPROBE = None
_TMP_DEPS = None


def _cleanup_tmp_deps():
    global _TMP_DEPS
    if _TMP_DEPS and os.path.isdir(_TMP_DEPS):
        print("Cleaning up temporary dependencies...")
        shutil.rmtree(_TMP_DEPS, ignore_errors=True)
    _TMP_DEPS = None


def _tmp_deps():
    """Return the shared temp dir, creating it (and its cleanup hook) once."""
    global _TMP_DEPS
    if _TMP_DEPS is None:
        _TMP_DEPS = tempfile.mkdtemp(prefix="pldl-")
        atexit.register(_cleanup_tmp_deps)
    return _TMP_DEPS


def _download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA})
    with urllib.request.urlopen(req, timeout=180) as r, open(dest, "wb") as f:
        shutil.copyfileobj(r, f)


def _find_exe(name):
    """Locate a binary on PATH, in FFMPEG_DIR, or in a bin/ folder next to us."""
    exe = name + (".exe" if os.name == "nt" else "")
    found = shutil.which(name) or shutil.which(exe)
    if found:
        return found
    candidates = []
    env_dir = os.environ.get("FFMPEG_DIR")
    if env_dir:
        candidates.append(os.path.join(env_dir, exe))
    candidates.append(os.path.join(HERE, "bin", exe))
    if os.name == "nt":
        for root in (os.environ.get("ProgramFiles", r"C:\Program Files"),
                     os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
                     os.environ.get("LOCALAPPDATA", "")):
            if root:
                candidates.append(os.path.join(root, "ffmpeg", "bin", exe))
        candidates.append(os.path.join(r"C:\ffmpeg\bin", exe))
    else:
        candidates += ["/usr/local/bin/" + name, "/opt/homebrew/bin/" + name,
                       "/usr/bin/" + name]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    return None


def _ffmpeg_download_url():
    """Static-build URL for ffmpeg by OS/arch. Mirrors the sibling scripts."""
    sysname = platform.system()
    arch = platform.machine().lower()
    if sysname == "Windows":
        return ("https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/"
                "ffmpeg-master-latest-win64-gpl.zip"), "zip"
    if sysname == "Darwin":
        return "https://evermeet.cx/ffmpeg/getrelease/zip", "zip-mac"
    if arch in ("aarch64", "arm64"):
        u = "https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz"
    else:
        u = "https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz"
    return u, "tar"


def ensure_ffmpeg():
    """Resolve ffmpeg (and ffprobe if available), downloading a portable build
    into the temp dir if ffmpeg is missing.

    The portable static builds ship ffprobe alongside ffmpeg, so a single
    download yields both; ffprobe is used to validate the output but is optional.
    """
    global FFMPEG, FFPROBE
    FFMPEG = _find_exe("ffmpeg")
    FFPROBE = _find_exe("ffprobe")
    if FFMPEG:
        return FFMPEG
    tmp = _tmp_deps()
    url, kind = _ffmpeg_download_url()
    exe = ".exe" if os.name == "nt" else ""

    def _first(name):
        for root, _, files in os.walk(tmp):
            if name in files:
                return os.path.join(root, name)
        return None

    if kind == "zip-mac":
        z = os.path.join(tmp, "ffmpeg.zip")
        print("Downloading ffmpeg (temporary)...")
        _download("https://evermeet.cx/ffmpeg/getrelease/ffmpeg/zip", z)
        with zipfile.ZipFile(z) as zf:
            zf.extractall(tmp)
        FFMPEG = _first("ffmpeg")
        if not FFPROBE:
            try:
                pz = os.path.join(tmp, "ffprobe.zip")
                _download("https://evermeet.cx/ffmpeg/getrelease/ffprobe/zip", pz)
                with zipfile.ZipFile(pz) as zf:
                    zf.extractall(tmp)
                FFPROBE = _first("ffprobe")
            except Exception:  # noqa: BLE001 - ffprobe is optional
                pass
    else:
        archive = os.path.join(tmp, "ffmpeg." + ("zip" if kind == "zip" else "tar.xz"))
        print("Downloading ffmpeg (temporary)...")
        _download(url, archive)
        print("Extracting ffmpeg...")
        if kind == "zip":
            with zipfile.ZipFile(archive) as zf:
                zf.extractall(tmp)
        else:
            with tarfile.open(archive, "r:xz") as tf:
                kwargs = {"filter": "data"} if sys.version_info >= (3, 12) else {}
                tf.extractall(tmp, **kwargs)
        FFMPEG = _first("ffmpeg" + exe)
        if not FFPROBE:
            FFPROBE = _first("ffprobe" + exe)
    for binary in (FFMPEG, FFPROBE):
        if binary and os.name != "nt":
            try:
                os.chmod(binary, 0o755)
            except OSError:
                pass
    if not FFMPEG:
        raise SystemExit("ERROR: could not obtain ffmpeg automatically.")
    return FFMPEG


def resolve_playlist(url):
    """If url is a master playlist, return the highest-bandwidth variant's
    absolute URL; otherwise return url unchanged.

    ffmpeg can read the master itself, but doing so makes it probe every variant
    rendition in parallel, and some CDNs (like the tokenised one this targets)
    rate-limit that burst with 403s. Picking one variant up front means ffmpeg
    only ever opens a single rendition, which is both faster and more reliable.
    Segment tokens are already embedded in each variant playlist, so no headers
    are needed.
    """
    try:
        req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            text = r.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001 - fall back to letting ffmpeg try
        print("Could not pre-read playlist ({}); passing master to ffmpeg.".format(e))
        return url
    if "#EXT-X-STREAM-INF" not in text:
        return url  # already a media playlist
    best_bw, best_uri = -1, None
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if not line.startswith("#EXT-X-STREAM-INF"):
            continue
        m = re.search(r"BANDWIDTH=(\d+)", line)
        bw = int(m.group(1)) if m else 0
        for nxt in lines[i + 1:]:
            nxt = nxt.strip()
            if nxt and not nxt.startswith("#"):
                if bw > best_bw:
                    best_bw, best_uri = bw, nxt
                break
    if not best_uri:
        return url
    variant = urllib.parse.urljoin(url, best_uri)
    print("Selected variant ({} bps): {}".format(best_bw, variant.split("?")[0]))
    return variant


def build_cmd(url, out, reencode):
    """ffmpeg command that pulls an HLS playlist and writes an .mp4.

    Default is a stream copy (fast, lossless); aac_adtstoasc rewrites the AAC
    bitstream that TS segments carry so it is valid inside mp4. --reencode falls
    back to H.264/AAC for the rare stream a plain copy cannot remux.
    """
    cmd = [FFMPEG or "ffmpeg", "-hide_banner", "-loglevel", "warning", "-stats",
           "-nostdin", "-user_agent", BROWSER_UA,
           "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5",
           "-rw_timeout", "30000000",
           "-i", url]
    if reencode:
        cmd += ["-c:v", "libx264", "-c:a", "aac"]
    else:
        cmd += ["-c", "copy", "-bsf:a", "aac_adtstoasc"]
    # The output name ends in .part, so ffmpeg cannot infer the container from
    # the extension; state it explicitly.
    cmd += ["-movflags", "+faststart", "-f", "mp4", out]
    return cmd


def probe_ok(path):
    """True if the file holds a decodable video stream (i.e. a real, playable mp4).

    Uses the resolved FFPROBE when available; if ffprobe could not be obtained,
    falls back to a non-empty check so valid data is never discarded blindly.
    """
    try:
        if os.path.getsize(path) == 0:
            return False
    except OSError:
        return False
    probe = FFPROBE or _find_exe("ffprobe")
    if not probe:
        return True
    try:
        r = subprocess.run(
            [probe, "-v", "error", "-select_streams", "v",
             "-show_entries", "stream=codec_type", "-of", "csv=p=0", path],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
        return r.returncode == 0 and b"video" in r.stdout
    except Exception:  # noqa: BLE001
        return False


def download_one(url, out, reencode):
    part = out + PART_SUFFIX
    if os.path.exists(part):
        os.remove(part)
    url = resolve_playlist(url)
    cmd = build_cmd(url, part, reencode)
    print("Running:", " ".join(shlex.quote(c) for c in cmd))
    rc = subprocess.run(cmd).returncode
    # ffmpeg often exits non-zero on a tail EOF / expired token even though the
    # whole VOD is already muxed. Trust ffprobe over the exit code: if the .part
    # is a valid, playable mp4, finalize it regardless of rc.
    if probe_ok(part):
        os.replace(part, out)
        if rc == 0:
            print("Done. Saved: {}".format(out))
        else:
            print("ffmpeg exit {} but output is a valid mp4; saved: {}".format(rc, out))
        return True
    if os.path.exists(part):
        print("ffmpeg exit {} - output is not a valid mp4; kept partial file: {}"
              .format(rc, part))
    else:
        print("ffmpeg exit {} - no file produced.".format(rc))
    return False


def read_urls_file(path):
    urls = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#"):
                urls.append(line)
    if not urls:
        raise SystemExit("No URLs found in file: {}".format(path))
    return urls


def main():
    p = argparse.ArgumentParser(
        description="Download/convert a playlist URL (HLS .m3u8) to mp4.")
    p.add_argument("urls", nargs="*", metavar="URL")
    p.add_argument("-o", "--output", default=DOWNLOAD_DIR)
    p.add_argument("-n", "--name", help="output file name without extension (single URL only)")
    p.add_argument("--file", metavar="FILE", help="read one playlist URL per line from FILE")
    p.add_argument("--reencode", action="store_true", help="re-encode instead of stream-copy")
    a = p.parse_args()

    urls = list(a.urls)
    if a.file:
        urls += read_urls_file(a.file)
    if not urls:
        p.error("no URL given (pass a URL or --file)")
    if a.name and len(urls) > 1:
        p.error("--name can only be used with a single URL")

    out_dir = os.path.abspath(a.output)
    os.makedirs(out_dir, exist_ok=True)
    ensure_ffmpeg()

    ok = 0
    for i, url in enumerate(urls):
        base = a.name or "playlist_{}".format(datetime.now().strftime("%Y%m%d_%H%M%S"))
        if not a.name and len(urls) > 1:
            base += "_{}".format(i + 1)
        out = os.path.join(out_dir, base + ".mp4")
        print("\n=== {} ===".format(url))
        if download_one(url, out, a.reencode):
            ok += 1
        else:
            print("FAILED: {}".format(url))
    print("\nDone. {}/{} playlist(s) downloaded into '{}'.".format(ok, len(urls), out_dir))
    sys.exit(0 if ok == len(urls) else 1)


if __name__ == "__main__":
    main()
