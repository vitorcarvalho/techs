#!/usr/bin/env python3
"""Download N seconds (or until a stop key) of a tvvoo/vavoo live HLS stream.

The stream source matches the session captured in bin.pt.har: the tvvoo Stremio
addon hosted at tvvoo.hayd.uk. The addon resolves a channel id to a playable
HLS (.m3u8) URL whose .ts segments carry muxed audio+video; ffmpeg records them
with a stream copy so both tracks are preserved.

The script is self-contained and portable: if ffmpeg/ffprobe are not found on
the system it downloads portable static builds into an isolated temporary folder
(per OS/arch) and removes them again on exit.

Recordings are written to a temporary "<name>.part" file and renamed to the
final name only after a clean finish. On startup the script scans for leftover
".part" files from a previous run, recovers the ones that are still playable and
deletes the corrupted ones.

Usage:
  python3 download_live_stream.py [SECONDS] [options]

  SECONDS              how many seconds to record. If omitted, recording runs
                       until you press the stop key (default: 's').

Options:
  --id ID             channel id to record (default: "vavoo_SIC RADICAL|group:pt")
  --search TEXT       print channels whose name matches TEXT, then exit
  --list [CC]         print channels for a country code (uk, it, ...) then exit
  --format {mp4,ts}   output container (default: mp4)
  --stop-key K        key that stops an untimed recording (default: s)
  --base URL          addon base url (default: the one seen in the HAR)
"""
import argparse
import atexit
import json
import os
import platform
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime

ADDON_BASE = "https://tvvoo.hayd.uk/cfg-it-uk-fr-de-pt-es-al-tr-nl-ar-bk-ru-ro-pl-bg"
DEFAULT_ID = "vavoo_SIC RADICAL|group:pt"
BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/116.0.0.0 Safari/537.36")
HERE = os.path.dirname(os.path.abspath(__file__))
DOWNLOAD_DIR = os.path.join(HERE, "downloads")
PART_SUFFIX = ".part"  # recordings write here; renamed to the final name on success

# ffmpeg/ffprobe are resolved lazily by ensure_ffmpeg(); if they are not found on
# the system they are fetched into an isolated temp dir that is removed on exit.
FFMPEG = None
FFPROBE = None
HAS_FFPROBE = False
_TMP_DEPS = None  # temp dir holding downloaded binaries, cleaned up at exit


def _find_exe(name):
    """Locate an ffmpeg/ffprobe binary even when it isn't on PATH.

    Search order: PATH, the FFMPEG_DIR env var, a "bin" folder next to this
    script, then the usual per-OS install locations.
    """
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
    """Static-build URL for ffmpeg (and, where bundled, ffprobe) by OS/arch.
    Mirrors the sibling downloader scripts in this repo."""
    sysname = platform.system()
    arch = platform.machine().lower()
    if sysname == "Windows":
        return ("https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/"
                "ffmpeg-master-latest-win64-gpl.zip"), "zip"
    if sysname == "Darwin":
        # evermeet.cx ships ffmpeg and ffprobe as separate zips (x86_64 builds
        # that run under Rosetta on Apple Silicon).
        return "https://evermeet.cx/ffmpeg/getrelease/zip", "zip-mac"
    # Linux: johnvansickle static builds.
    if arch in ("aarch64", "arm64"):
        u = "https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz"
    else:
        u = "https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz"
    return u, "tar"


def _download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        shutil.copyfileobj(r, f)


def _cleanup_tmp_deps():
    global _TMP_DEPS
    if _TMP_DEPS and os.path.isdir(_TMP_DEPS):
        print("Cleaning up temporary dependencies...")
        shutil.rmtree(_TMP_DEPS, ignore_errors=True)
    _TMP_DEPS = None


def _fetch_ffmpeg_into_tmp():
    """Download ffmpeg/ffprobe into an isolated temp dir and return their paths."""
    global _TMP_DEPS
    _TMP_DEPS = tempfile.mkdtemp(prefix="lsdl-")
    atexit.register(_cleanup_tmp_deps)
    url, kind = _ffmpeg_download_url()
    exe = ".exe" if os.name == "nt" else ""

    def _first(name):
        for root, _, files in os.walk(_TMP_DEPS):
            if name in files:
                return os.path.join(root, name)
        return None

    if kind == "zip-mac":
        for name in ("ffmpeg", "ffprobe"):
            z = os.path.join(_TMP_DEPS, name + ".zip")
            print("Downloading {} (temporary)...".format(name))
            _download("https://evermeet.cx/ffmpeg/getrelease/" + name + "/zip", z)
            with zipfile.ZipFile(z) as zf:
                zf.extractall(_TMP_DEPS)
        ffmpeg, ffprobe = _first("ffmpeg"), _first("ffprobe")
    else:
        archive = os.path.join(_TMP_DEPS, "ffmpeg." + ("zip" if kind == "zip" else "tar.xz"))
        print("Downloading ffmpeg (temporary)...")
        _download(url, archive)
        print("Extracting ffmpeg...")
        if kind == "zip":
            with zipfile.ZipFile(archive) as zf:
                zf.extractall(_TMP_DEPS)
        else:
            with tarfile.open(archive, "r:xz") as tf:
                kwargs = {"filter": "data"} if sys.version_info >= (3, 12) else {}
                tf.extractall(_TMP_DEPS, **kwargs)
        ffmpeg, ffprobe = _first("ffmpeg" + exe), _first("ffprobe" + exe)

    for p in (ffmpeg, ffprobe):
        if p and os.name != "nt":
            try:
                os.chmod(p, 0o755)
            except OSError:
                pass
    return ffmpeg, ffprobe


def ensure_ffmpeg():
    """Resolve ffmpeg/ffprobe, downloading portable builds if they are missing.
    Sets the module-level FFMPEG/FFPROBE/HAS_FFPROBE and returns nothing."""
    global FFMPEG, FFPROBE, HAS_FFPROBE
    FFMPEG = _find_exe("ffmpeg")
    FFPROBE = _find_exe("ffprobe")
    if not FFMPEG:
        try:
            FFMPEG, FFPROBE = _fetch_ffmpeg_into_tmp()
        except Exception as e:
            _cleanup_tmp_deps()
            raise SystemExit("ERROR: could not obtain ffmpeg automatically: {}\n"
                             "Install ffmpeg manually or set FFMPEG_DIR.".format(e))
    if not FFMPEG:
        raise SystemExit("ERROR: ffmpeg not found and could not be downloaded.")
    HAS_FFPROBE = FFPROBE is not None


def _get(url):
    req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def resolve_stream(base, sid):
    """Ask the addon for the playable HLS url + the headers it must be read with."""
    path = base.rstrip("/") + "/stream/tv/" + urllib.parse.quote(sid, safe="") + ".json"
    data = json.loads(_get(path))
    streams = data.get("streams") or []
    if not streams:
        raise SystemExit("No streams returned for id: " + sid)
    s = streams[0]
    hints = s.get("behaviorHints", {}) or {}
    headers = hints.get("headers") or hints.get("proxyHeaders") or {}
    return s["url"], headers, s.get("title", sid)


def country_codes(base):
    tag = "cfg-"
    seg = [p for p in base.split("/") if p.startswith(tag)]
    if not seg:
        return ["uk"]
    codes = seg[0][len(tag):].split("-")
    return [c for c in codes if c and c != "ex"]


def list_channels(base, cc, needle=None):
    url = base.rstrip("/") + "/catalog/tv/vavoo_tv_" + cc + ".json"
    for m in json.loads(_get(url)).get("metas", []):
        name = m.get("name", "")
        if needle and needle.lower() not in name.lower():
            continue
        print("{}\t{}".format(m.get("id", ""), name))


def build_cmd(url, headers, out, seconds, fmt):
    ua = headers.get("User-Agent", BROWSER_UA)
    extra = "".join("{}: {}\r\n".format(k, v)
                    for k, v in headers.items() if k.lower() != "user-agent")
    cmd = [FFMPEG or "ffmpeg", "-hide_banner", "-loglevel", "warning", "-stats", "-user_agent", ua]
    if extra:
        cmd += ["-headers", extra]
    cmd += ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5",
            "-i", url, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy"]
    if seconds:
        cmd += ["-t", str(seconds)]
    cmd += (["-f", "mp4", "-movflags", "+faststart"] if fmt == "mp4" else ["-f", "mpegts"])
    cmd += [out]
    return cmd


def _quit(proc):
    try:
        if proc.stdin and not proc.stdin.closed:
            proc.stdin.write(b"q")
            proc.stdin.flush()
    except Exception:
        try:
            proc.terminate()
        except Exception:
            pass


def _key_watch(proc, stop_key):
    if not sys.stdin.isatty():
        return
    if os.name == "nt":
        _key_watch_windows(proc, stop_key)
    else:
        _key_watch_unix(proc, stop_key)


def _key_watch_windows(proc, stop_key):
    import msvcrt
    import time
    while proc.poll() is None:
        if msvcrt.kbhit():
            ch = msvcrt.getwch()
            if ch.lower() == stop_key.lower():
                print("\n[{}] pressed - stopping...".format(stop_key))
                _quit(proc)
                break
        time.sleep(0.1)


def _key_watch_unix(proc, stop_key):
    import termios
    import tty
    import select
    fd = sys.stdin.fileno()
    old = termios.tcgetattr(fd)
    try:
        tty.setcbreak(fd)
        while proc.poll() is None:
            r, _, _ = select.select([sys.stdin], [], [], 0.2)
            if r and sys.stdin.read(1).lower() == stop_key.lower():
                print("\n[{}] pressed - stopping...".format(stop_key))
                _quit(proc)
                break
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, old)


def record(cmd, stop_key):
    os.makedirs(DOWNLOAD_DIR, exist_ok=True)
    print("Running:", " ".join(shlex.quote(c) for c in cmd))
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    threading.Thread(target=_key_watch, args=(proc, stop_key), daemon=True).start()
    try:
        proc.wait()
    except KeyboardInterrupt:
        _quit(proc)
        proc.wait()
    return proc.returncode


def probe_ok(path):
    """True if the file holds a decodable video stream (i.e. not corrupted).

    Uses the resolved FFPROBE if available; otherwise (e.g. during startup
    cleanup before ffmpeg is provisioned) falls back to a non-empty check so
    valid data is never deleted blindly.
    """
    try:
        if os.path.getsize(path) == 0:
            return False
    except OSError:
        return False
    probe = FFPROBE or _find_exe("ffprobe")
    if not probe:
        return os.path.getsize(path) > 0
    try:
        r = subprocess.run(
            [probe, "-v", "error", "-select_streams", "v",
             "-show_entries", "stream=codec_type", "-of", "csv=p=0", path],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)
        return r.returncode == 0 and b"video" in r.stdout
    except Exception:
        return False


def cleanup_temp_files():
    """On startup, deal with leftover *.part files from a previous run:
    recover the ones that are still playable, delete the corrupted ones."""
    if not os.path.isdir(DOWNLOAD_DIR):
        return
    parts = sorted(f for f in os.listdir(DOWNLOAD_DIR) if f.endswith(PART_SUFFIX))
    if not parts:
        return
    print("Found {} leftover temp file(s) from a previous run - checking...".format(len(parts)))
    for name in parts:
        path = os.path.join(DOWNLOAD_DIR, name)
        final = path[:-len(PART_SUFFIX)]
        if probe_ok(path) and not os.path.exists(final):
            os.replace(path, final)
            print("  recovered (still playable): {}".format(os.path.basename(final)))
        else:
            try:
                os.remove(path)
                print("  removed corrupted: {}".format(name))
            except OSError as e:
                print("  could not remove {}: {}".format(name, e))


def main():
    p = argparse.ArgumentParser(description="Download a tvvoo/vavoo live HLS stream.")
    p.add_argument("seconds", nargs="?", type=int, help="seconds to record (omit = until stop key)")
    p.add_argument("--id", default=DEFAULT_ID)
    p.add_argument("--search", metavar="TEXT")
    p.add_argument("--list", nargs="?", const="uk", metavar="CC")
    p.add_argument("--format", choices=["mp4", "ts"], default="mp4")
    p.add_argument("--stop-key", default="s")
    p.add_argument("--base", default=ADDON_BASE)
    a = p.parse_args()

    cleanup_temp_files()

    if a.list is not None:
        list_channels(a.base, a.list)
        return
    if a.search:
        for cc in country_codes(a.base):
            list_channels(a.base, cc, a.search)
        return

    ensure_ffmpeg()
    url, headers, title = resolve_stream(a.base, a.id)
    print("Channel:", title)
    safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in title).strip("_") or "stream"
    out = os.path.join(DOWNLOAD_DIR, "{}_{}.{}".format(
        safe, datetime.now().strftime("%Y%m%d_%H%M%S"), a.format))
    part = out + PART_SUFFIX
    if a.seconds:
        print("Recording {}s -> {}".format(a.seconds, out))
    else:
        print("Recording until '{}' is pressed (or Ctrl+C) -> {}".format(a.stop_key, out))
    rc = record(build_cmd(url, headers, part, a.seconds, a.format), a.stop_key)
    if rc == 0 and probe_ok(part):
        os.replace(part, out)
        print("Done (ffmpeg exit 0). Saved: {}".format(out))
    elif os.path.exists(part):
        print("ffmpeg exit {} - kept partial temp file: {}".format(rc, part))
        print("Re-run the script and it will verify/clean this file.")
    else:
        print("ffmpeg exit {} - no file produced.".format(rc))


if __name__ == "__main__":
    main()
