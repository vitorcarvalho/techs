#!/usr/bin/env python3
"""Download videos or images from Twitter/X, Instagram and Reddit posts.

One post URL in, the media out. Videos (X videos, IG reels/videos, v.redd.it)
are fetched with yt-dlp; still images and multi-image galleries/carousels
(X photos, IG posts) are fetched with gallery-dl. Reddit is driven entirely
through yt-dlp (its bot protection blocks gallery-dl): for Reddit image posts
the direct i.redd.it URLs are scraped from yt-dlp's output and fetched directly.
The script picks the right tool automatically, so the same command works for
either media type.

Like the sibling downloaders in this repo it is self-contained and portable: if
yt-dlp, gallery-dl or ffmpeg are not on the system it downloads them into an
isolated temporary folder (per OS/arch) and removes them again on exit. yt-dlp
ships standalone binaries; gallery-dl is pure Python and is pip-installed into
the temp folder and run as a module, so it works on every OS Python runs on.

Some posts on Instagram and X require you to be logged in. Pass
--cookies-from-browser BROWSER (chrome, firefox, edge, safari, ...) to reuse a
browser session for those.

Usage:
  python3 social_downloader.py URL [URL ...] [options]

Options:
  -o, --output DIR            where to save media (default: ./downloads)
  --cookies-from-browser B    reuse a browser's cookies (chrome/firefox/...)
  --cookies FILE              use a Netscape-format cookies.txt file
  --media {auto,video,image}  force a tool instead of auto-detecting (default: auto)
"""
import argparse
import atexit
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
import urllib.request
import zipfile

BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/116.0.0.0 Safari/537.36")
HERE = os.path.dirname(os.path.abspath(__file__))
DOWNLOAD_DIR = os.path.join(HERE, "downloads")

# GitHub standalone yt-dlp binaries by OS/arch.
YTDLP_ASSETS = {
    "Windows": "yt-dlp.exe",
    "Darwin": "yt-dlp_macos",
    "Linux": "yt-dlp_linux",
    "Linux-arm64": "yt-dlp_linux_aarch64",
}
YTDLP_BASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/"
# gallery-dl is pure Python; it is pip-installed into the temp dir on any OS.

# Reddit blocks gallery-dl at the network layer, and yt-dlp cannot download
# i.redd.it images (its generic extractor gets bounced to a login wrapper). But
# yt-dlp *does* resolve the reddit post and print the direct media URLs, which we
# scrape from its output and fetch ourselves with a plain GET (that works fine).
_REDDIT_MEDIA = re.compile(
    r"https?://(?:i|preview)\.redd\.it/[A-Za-z0-9_\-./]+"
    r"\.(?:jpe?g|png|gif|gifv|webp|mp4)")

# Resolved lazily; anything downloaded lives under _TMP_DEPS and is cleaned up.
FFMPEG = None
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
        _TMP_DEPS = tempfile.mkdtemp(prefix="sdl-")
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
    """Resolve ffmpeg, downloading a portable build into the temp dir if missing.
    yt-dlp needs it to mux the separate audio/video streams of v.redd.it/X."""
    global FFMPEG
    FFMPEG = _find_exe("ffmpeg")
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
    if FFMPEG and os.name != "nt":
        try:
            os.chmod(FFMPEG, 0o755)
        except OSError:
            pass
    if not FFMPEG:
        raise SystemExit("ERROR: could not obtain ffmpeg automatically.")
    return FFMPEG


def ensure_ytdlp():
    """Return a runnable yt-dlp command, downloading the standalone binary if
    it is not already installed on the system."""
    found = _find_exe("yt-dlp")
    if found:
        return [found]
    sysname = platform.system()
    arch = platform.machine().lower()
    key = sysname
    if sysname == "Linux" and arch in ("aarch64", "arm64"):
        key = "Linux-arm64"
    asset = YTDLP_ASSETS.get(key)
    if not asset:
        raise SystemExit("ERROR: unsupported platform for yt-dlp: {} {}".format(sysname, arch))
    tmp = _tmp_deps()
    dest = os.path.join(tmp, asset)
    print("Downloading yt-dlp (temporary)...")
    _download(YTDLP_BASE + asset, dest)
    if os.name != "nt":
        try:
            os.chmod(dest, 0o755)
        except OSError:
            pass
    return [dest]


def ensure_gallerydl():
    """Return a runnable gallery-dl command. Prefer an installed binary/module;
    otherwise pip-install the wheel into the temp dir and run it as a module."""
    found = _find_exe("gallery-dl")
    if found:
        return [found], dict(os.environ)
    tmp = _tmp_deps()
    target = os.path.join(tmp, "gdl")
    if not os.path.isdir(target):
        print("Installing gallery-dl (temporary) from PyPI...")
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet",
                        "--target", target, "gallery-dl"], check=True)
    env = dict(os.environ)
    env["PYTHONPATH"] = target + os.pathsep + env.get("PYTHONPATH", "")
    return [sys.executable, "-m", "gallery_dl"], env


def classify(url):
    """Guess whether a post URL points at a video or at still image(s).

    The path shape is a reliable hint across all three sites: reels/video/status
    with media are videos, while /p/ posts and gallery/comment links are images.
    When it is genuinely ambiguous we return "video" and rely on the yt-dlp ->
    gallery-dl fallback in download_one() to catch the image case.
    """
    u = url.lower()
    if "instagram.com" in u:
        return "video" if ("/reel/" in u or "/reels/" in u or "/tv/" in u) else "image"
    if "reddit.com" in u or "redd.it" in u:
        return "image" if ("/gallery/" in u or "i.redd.it" in u) else "video"
    # twitter/x and anything else: photo links are unambiguous, else try video.
    if "/photo/" in u or "/media" in u:
        return "image"
    return "video"


def is_reddit(url):
    u = url.lower()
    return "reddit.com" in u or "redd.it" in u


def run_ytdlp(url, out_dir, cookie_args, capture=False):
    """Run yt-dlp for a URL. With capture=True the combined output is returned
    (used to scrape reddit image URLs) instead of being streamed to the console."""
    cmd = ensure_ytdlp() + [
        "--ffmpeg-location", ensure_ffmpeg(),
        "--no-overwrites", "--no-part", "--restrict-filenames",
        "--merge-output-format", "mp4",
        "-o", os.path.join(out_dir, "%(uploader_id,uploader,id)s_%(id)s.%(ext)s"),
    ] + cookie_args + [url]
    print("Running yt-dlp:", url)
    if capture:
        r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           text=True)
        return r.returncode, r.stdout
    return subprocess.run(cmd).returncode


def download_reddit_images(text, out_dir):
    """Fetch any i.redd.it/preview.redd.it media URLs found in yt-dlp's output.

    Reddit serves these directly to a plain GET even though yt-dlp/gallery-dl get
    blocked or bounced. Returns the number of files successfully downloaded.
    """
    urls = set()
    for m in _REDDIT_MEDIA.finditer(text):
        urls.add(m.group(0))
    for m in re.finditer(r"media\?url=([^\s\"']+)", text):
        mm = _REDDIT_MEDIA.match(urllib.parse.unquote(m.group(1)))
        if mm:
            urls.add(mm.group(0))
    got = 0
    for u in sorted(urls):
        name = os.path.basename(urllib.parse.urlparse(u).path)
        dest = os.path.join(out_dir, name)
        if os.path.exists(dest):
            got += 1
            continue
        req = urllib.request.Request(
            u, headers={"User-Agent": BROWSER_UA,
                        "Referer": "https://www.reddit.com/"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
                shutil.copyfileobj(r, f)
            print("Downloaded image:", dest)
            got += 1
        except Exception as e:  # noqa: BLE001 - report and continue
            print("Failed to download {}: {}".format(u, e))
    return got


def run_gallerydl(url, out_dir, cookie_args):
    base, env = ensure_gallerydl()
    cmd = base + ["--dest", out_dir, "--no-mtime"] + cookie_args + [url]
    print("Running gallery-dl:", url)
    return subprocess.run(cmd, env=env).returncode


def download_one(url, out_dir, media, yt_cookies, gdl_cookies):
    """Download a single post. In auto mode a guessed video that turns out to be
    image-only falls back to the other engine.

    Reddit is special-cased: gallery-dl is blocked by Reddit's bot protection, so
    we always drive Reddit through yt-dlp and, when it is an image post, scrape the
    direct i.redd.it URLs from yt-dlp's output and fetch them ourselves.
    """
    if is_reddit(url):
        rc, out = run_ytdlp(url, out_dir, yt_cookies, capture=True)
        sys.stdout.write(out)
        if rc == 0:
            return True
        n = download_reddit_images(out, out_dir)
        if n:
            print("Downloaded {} image(s) from reddit post.".format(n))
            return True
        return False

    kind = media if media != "auto" else classify(url)
    if kind == "image":
        if run_gallerydl(url, out_dir, gdl_cookies) == 0:
            return True
        if media == "auto":
            print("gallery-dl found nothing - trying yt-dlp...")
            return run_ytdlp(url, out_dir, yt_cookies) == 0
        return False
    if run_ytdlp(url, out_dir, yt_cookies) == 0:
        return True
    if media == "auto":
        print("yt-dlp found no video - trying gallery-dl (images)...")
        return run_gallerydl(url, out_dir, gdl_cookies) == 0
    return False


def main():
    p = argparse.ArgumentParser(
        description="Download videos or images from Twitter/X, Instagram and Reddit.")
    p.add_argument("urls", nargs="+", metavar="URL")
    p.add_argument("-o", "--output", default=DOWNLOAD_DIR)
    p.add_argument("--cookies-from-browser", metavar="BROWSER")
    p.add_argument("--cookies", metavar="FILE")
    p.add_argument("--media", choices=["auto", "video", "image"], default="auto")
    a = p.parse_args()

    out_dir = os.path.abspath(a.output)
    os.makedirs(out_dir, exist_ok=True)

    yt_cookies, gdl_cookies = [], []
    if a.cookies_from_browser:
        yt_cookies = ["--cookies-from-browser", a.cookies_from_browser]
        gdl_cookies = ["--cookies-from-browser", a.cookies_from_browser]
    elif a.cookies:
        yt_cookies = ["--cookies", a.cookies]
        gdl_cookies = ["--cookies", a.cookies]

    ok = 0
    for url in a.urls:
        print("\n=== {} ===".format(url))
        if download_one(url, out_dir, a.media, yt_cookies, gdl_cookies):
            ok += 1
        else:
            print("FAILED: {}".format(url))
    print("\nDone. {}/{} URL(s) downloaded into '{}'.".format(ok, len(a.urls), out_dir))
    sys.exit(0 if ok == len(a.urls) else 1)


if __name__ == "__main__":
    main()
