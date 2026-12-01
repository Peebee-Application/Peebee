"""One bounded cron run: discover -> download -> Cloudinary -> bot-owned Stream post."""
import json
import os
from pathlib import Path
import subprocess
import shutil
import sys
import tempfile
import urllib.error
import urllib.request
from urllib.parse import urlparse


def api(path, body):
    base = os.environ["PEEBEE_API_URL"].rstrip("/")
    if urlparse(base).scheme != "https":
        raise ValueError("PEEBEE_API_URL must use HTTPS")
    request = urllib.request.Request(
        base + "/v1/internal/stream-imports/" + path,
        data=json.dumps(body).encode(), method="POST",
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["STREAM_IMPORT_RUNNER_TOKEN"].strip(), "User-Agent": "Peebee-Stream-Importer/1.0"},
    )
    # Never forward the machine credential through a redirect.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=60) as response:
        return json.load(response)


def ytdlp(args, timeout):
    result = subprocess.run(
        [sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-warnings", "--js-runtimes", "node", *args],
        capture_output=True, text=True, timeout=timeout, check=True,
    )
    return result.stdout


def normalize_video(entry):
    thumbnails = entry.get("thumbnails") or []
    thumbnail = entry.get("thumbnail") or (thumbnails[-1].get("url") if thumbnails else None)
    return {"url": str(entry.get("webpage_url") or entry.get("url") or "")[:500],
            "title": str(entry.get("title") or "Video")[:300], "creator": str(entry.get("uploader") or entry.get("channel") or "")[:160],
            "duration": entry.get("duration"), "views": entry.get("view_count"), "width": entry.get("width"), "height": entry.get("height"),
            "timestamp": entry.get("timestamp"), "thumbnail": str(thumbnail)[:2000] if thumbnail else None}


def search_videos(query, platform, cfg):
    if platform == "youtube":
        target = f"ytsearch{cfg['searchResultLimit']}:{query}"
        try:
            info = json.loads(ytdlp(["--ignore-errors", "--skip-download", "--dump-single-json", "--", target], cfg["downloadTimeoutSeconds"]))
            if not any(info.get("entries") or []):
                raise ValueError("Full metadata unavailable")
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as error:
            reason = "metadata_unavailable"
            diagnostic = str(getattr(error, "stderr", "") or "").lower()
            if "confirm" in diagnostic and "bot" in diagnostic:
                reason = "source_verification_required"
            elif "certificate" in diagnostic:
                reason = "source_certificate_error"
            print(f"YouTube search falling back to listing metadata reason={reason}", file=sys.stderr)
            # Search listings can remain public when individual player metadata is restricted.
            # Keep missing fields unknown so filters never infer views, age or orientation.
            info = json.loads(ytdlp(["--flat-playlist", "--skip-download", "--dump-single-json", "--", target], cfg["downloadTimeoutSeconds"]))
        return [normalize_video(v) for v in (info.get("entries") or []) if v][:cfg["searchResultLimit"]]
    # yt-dlp has no TikTok keyword-search extractor. Use a bounded hosted search adapter.
    token = os.environ.get("APIFY_TOKEN")
    if not token:
        raise ValueError("TikTok keyword search requires APIFY_TOKEN on the hosted runner")
    request = urllib.request.Request(
        "https://api.apify.com/v2/acts/clockworks~tiktok-scraper/run-sync-get-dataset-items?timeout=" + str(min(300, cfg["downloadTimeoutSeconds"])),
        data=json.dumps({"searchQueries": [query], "searchSection": "/video", "resultsPerPage": cfg["searchResultLimit"], "shouldDownloadVideos": False}).encode(),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(request, timeout=cfg["downloadTimeoutSeconds"]) as response:
        entries = json.load(response)
    videos = []
    for item in entries[:cfg["searchResultLimit"]]:
        meta = item.get("videoMeta") or {}
        author = item.get("authorMeta") or {}
        videos.append(normalize_video({"webpage_url": item.get("webVideoUrl"), "title": item.get("text"),
            "uploader": author.get("name") or item.get("authorMeta.name"), "duration": meta.get("duration") or item.get("videoMeta.duration"),
            "width": meta.get("width"), "height": meta.get("height"), "view_count": item.get("playCount"),
            "timestamp": item.get("createTime"), "thumbnail": meta.get("coverUrl")}))
    return videos


def discover(work):
    source = work["source"]
    cfg = work["config"]
    if source.get("query"):
        return search_videos(source["query"], source["platform"], cfg)
    url = source["url"]
    # A YouTube channel source means its Shorts tab, rather than all channel tabs.
    parsed = urlparse(url)
    if parsed.hostname in ("youtube.com", "www.youtube.com") and (parsed.path.startswith("/@") or parsed.path.startswith("/channel/")) and not parsed.path.rstrip("/").endswith("/shorts"):
        url = "https://www.youtube.com" + parsed.path.rstrip("/") + "/shorts"
    info = json.loads(ytdlp(["--flat-playlist", "--skip-download", "--dump-single-json", "--playlist-end", str(cfg["discoveryLimit"]), "--", url], cfg["downloadTimeoutSeconds"]))
    videos = []
    for entry in (info.get("entries") or [info])[:cfg["discoveryLimit"]]:
        if not entry:
            continue
        video_url = entry.get("webpage_url") or entry.get("url", "")
        if parsed.hostname in ("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be") and entry.get("id"):
            video_url = "https://www.youtube.com/watch?v=" + entry["id"]
        videos.append({"url": video_url, "title": str(entry.get("title") or "Video")[:300], "creator": str(entry.get("uploader") or entry.get("channel") or info.get("uploader") or "")[:160]})
    return videos


def ensure_media_tools():
    if all(shutil.which(tool) for tool in ("ffmpeg", "ffprobe", "curl")):
        return
    if os.environ.get("STREAM_IMPORT_INSTALL_MEDIA_TOOLS") != "true":
        raise RuntimeError("Install ffmpeg, ffprobe and curl on the downloader host")
    # Hosted searches need no media binaries. Install them only for a selected video.
    subprocess.run(["sudo", "apt-get", "update"], check=True, timeout=300)
    subprocess.run(["sudo", "apt-get", "install", "-y", "--no-install-recommends", "ffmpeg", "curl"], check=True, timeout=300)


def download(work, directory):
    ensure_media_tools()
    cfg = work["config"]
    output = ytdlp([
        "--no-playlist", "--no-simulate", "--no-progress", "--max-filesize", str(cfg["maxVideoMb"]) + "M",
        "--match-filter", "duration <= " + str(cfg["maxDurationSeconds"]),
        "--format", f"bv[height<={cfg['maxHeight']}]+ba/b[height<={cfg['maxHeight']}]",
        "--merge-output-format", "mp4", "--print", "after_move:filepath",
        "--output", str(Path(directory) / "video.%(ext)s"), "--", work["url"],
    ], cfg["downloadTimeoutSeconds"])
    lines = output.strip().splitlines()
    if not lines:
        raise ValueError("Downloader skipped video")
    path = Path(lines[-1]).resolve()
    if path.parent != Path(directory).resolve() or not path.is_file():
        raise ValueError("Downloader returned an invalid output file")
    if path.stat().st_size > cfg["maxVideoMb"] * 1024 * 1024:
        raise ValueError("Downloaded video exceeds size limit")
    # Validate actual media, including limits missing from upstream metadata.
    metadata = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(path)], capture_output=True, text=True, check=True, timeout=30).stdout)
    if float(metadata["format"]["duration"]) > cfg["maxDurationSeconds"]:
        raise ValueError("Downloaded video exceeds duration limit")
    if any(int(s.get("height", 0)) > cfg["maxHeight"] for s in metadata["streams"] if s.get("codec_type") == "video"):
        raise ValueError("Downloaded video exceeds resolution limit")
    return path


def upload(work, path):
    target = work["upload"]
    parsed = urlparse(target["url"])
    if parsed.scheme != "https" or parsed.netloc != "api.cloudinary.com" or not parsed.path.endswith("/video/upload"):
        raise ValueError("Unexpected upload destination")
    # curl streams the multipart file; no video is buffered in Python or sent through Peebee.
    args = ["curl", "--silent", "--show-error", "--fail-with-body", "--max-time", str(work["config"]["uploadTimeoutSeconds"]), "--request", "POST"]
    for key, value in target["fields"].items():
        args.extend(["--form-string", f"{key}={value}"])
    args.extend(["--form", f"file=@{path}", target["url"]])
    result = subprocess.run(args, capture_output=True, text=True, check=True, timeout=work["config"]["uploadTimeoutSeconds"] + 5)
    response = json.loads(result.stdout)
    if response.get("public_id") != target["publicId"]:
        raise ValueError("Cloudinary returned an unexpected asset")


def run():
    processed = 0
    limit = None
    while limit is None or processed < limit:
        work = api("next", {})
        limit = work["config"]["jobsPerRun"]
        if work["kind"] == "idle":
            break
        processed += 1
        token = {"leaseToken": work["leaseToken"]}
        if work["kind"] == "search":
            path = "searches/" + work["search"]["id"] + "/result"
            try:
                videos = search_videos(work["search"]["query"], work["search"]["platform"], work["config"])
            except Exception as error:
                print(f"Search failed id={work['search']['id']} error={type(error).__name__}", file=sys.stderr)
                api(path, {**token, "failed": True})
            else:
                api(path, {**token, "videos": videos})
        elif work["kind"] == "discover":
            path = "sources/" + work["source"]["id"] + "/result"
            token = {**token, "sourceReference": work.get("sourceReference")}
            try:
                videos = discover(work)
            except Exception as error:
                # Error text may contain signed URLs. Log only type and internal source ID.
                print(f"Discovery failed source={work['source']['id']} error={type(error).__name__}", file=sys.stderr)
                api(path, {**token, "failed": True})
            else:
                api(path, {**token, "videos": videos})
        else:
            path = "jobs/" + work["jobId"]
            try:
                if not work["upload"].get("alreadyUploaded"):
                    with tempfile.TemporaryDirectory(prefix="peebee-import-") as directory:
                        file = download(work, directory)
                        upload(work, file)
                result = api(path + "/complete", token)
                print(f"Imported job={work['jobId']} post={result['postId']}")
            except Exception as error:
                print(f"Import failed job={work['jobId']} error={type(error).__name__}", file=sys.stderr)
                api(path + "/failed", token)
    return processed


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        status = f" status={error.code}" if isinstance(error, urllib.error.HTTPError) else ""
        print(f"Runner stopped error={type(error).__name__}{status}", file=sys.stderr)
        sys.exit(1)
