"""One bounded cron run: discover -> download -> Cloudinary -> bot-owned Stream post."""
import json
import math
from datetime import datetime
from email.utils import parsedate_to_datetime
import os
from pathlib import Path
import subprocess
import shutil
import sys
import tempfile
import time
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


def number(value, scale=1):
    try:
        result = float(value) / scale
        return result if math.isfinite(result) and result >= 0 else None
    except (ValueError, TypeError):
        return None


def timestamp(value):
    if number(value) is not None:
        return number(value)
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
        except ValueError:
            try:
                return parsedate_to_datetime(value).timestamp()
            except (ValueError, TypeError):
                pass
    return None


class ApifyError(RuntimeError):
    def __init__(self, status, reason):
        super().__init__("Social search provider rejected the request")
        self.status = status
        self.reason = reason


def apify_items(actor, payload, cfg):
    token = os.environ.get("APIFY_TOKEN", "").strip()
    if not token:
        raise ValueError("Social keyword search requires APIFY_TOKEN on the hosted runner")
    request = urllib.request.Request(
        f"https://api.apify.com/v2/acts/{actor}/run-sync-get-dataset-items?timeout={min(300, cfg['downloadTimeoutSeconds'])}",
        data=json.dumps(payload).encode(), method="POST",
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": "Peebee-Stream-Importer/1.0"})
    # Credentials must never follow an upstream redirect to another origin.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=cfg["downloadTimeoutSeconds"]) as response:
            entries = json.load(response)
    except urllib.error.HTTPError as error:
        # Read only the structured error type, never log arbitrary bodies or messages.
        try:
            category = json.load(error).get("error", {}).get("type")
        except (ValueError, AttributeError, TypeError):
            category = None
        allowed = {"token-not-provided", "invalid-token", "token-expired", "insufficient-permissions", "actor-not-found", "user-insufficient-usage-credits", "actor-is-not-runnable"}
        raise ApifyError(error.code, category if category in allowed else "provider_rejected") from None
    if not isinstance(entries, list):
        raise ValueError("Search provider returned an invalid dataset")
    errors = [item for item in entries if isinstance(item, dict) and item.get("error")]
    if errors and len(errors) == len(entries) and any(item.get("error") != "no_items" for item in errors):
        raise ValueError("Search provider returned an error dataset")
    return [item for item in entries if isinstance(item, dict) and not item.get("error")][:cfg["searchResultLimit"]]


def social_search(query, platform, cfg):
    limit = cfg["searchResultLimit"]
    if platform == "tiktok":
        entries = apify_items("clockworks~tiktok-scraper", {"searchQueries": [query], "searchSection": "/video", "resultsPerPage": limit, "shouldDownloadVideos": False}, cfg)
    elif platform == "x":
        entries = apify_items("apidojo~twitter-scraper-lite", {"searchTerms": [f"({query}) filter:videos -filter:retweets"], "maxItems": limit, "sort": "Top"}, cfg)
    elif platform == "instagram":
        # This actor interprets commas as separate searches. Bound this to one keyword query.
        entries = apify_items("apify~instagram-search-scraper", {"search": query.replace(",", " "), "searchType": "popular", "searchLimit": limit}, cfg)
    elif platform == "facebook":
        entries = apify_items("apify~facebook-search-scraper", {"categories": [query], "searchType": "reels", "resultsLimit": limit}, cfg)
    else:
        raise ValueError("Unsupported search platform")
    videos = []
    for item in entries:
        if platform == "tiktok":
            meta, author = item.get("videoMeta") or {}, item.get("authorMeta") or {}
            video = {"webpage_url": item.get("webVideoUrl"), "title": item.get("text"), "uploader": author.get("name") or item.get("authorMeta.name"), "duration": number(meta.get("duration") or item.get("videoMeta.duration")), "width": number(meta.get("width")), "height": number(meta.get("height")), "view_count": number(item.get("playCount")), "timestamp": timestamp(item.get("createTime")), "thumbnail": meta.get("coverUrl")}
        elif platform == "instagram":
            if item.get("type") != "Video" and not item.get("videoUrl"):
                continue
            video = {"webpage_url": item.get("url") or ("https://www.instagram.com/reel/" + item["shortCode"] + "/" if item.get("shortCode") else ""), "title": item.get("caption"), "uploader": item.get("ownerUsername") or item.get("ownerFullName"), "duration": number(item.get("videoDuration")), "width": number(item.get("dimensionsWidth")), "height": number(item.get("dimensionsHeight")), "view_count": number(item.get("videoPlayCount") if item.get("videoPlayCount") is not None else item.get("videoViewCount")), "timestamp": timestamp(item.get("timestamp")), "thumbnail": item.get("displayUrl")}
        elif platform == "facebook":
            video = {"webpage_url": item.get("url"), "title": item.get("caption"), "uploader": item.get("authorName"), "duration": number(item.get("durationMs"), 1000), "width": number(item.get("width")), "height": number(item.get("height")), "view_count": number(item.get("playCount")), "timestamp": timestamp(item.get("timestamp")), "thumbnail": item.get("thumbnailUrl")}
        else:
            media = (item.get("extendedEntities") or item.get("extended_entities") or {}).get("media") or (item.get("entities") or {}).get("media") or []
            clip = next((m for m in media if isinstance(m, dict) and m.get("type") == "video"), None)
            if not clip:
                continue
            meta = clip.get("video_info") or clip.get("videoInfo") or {}
            video = {"webpage_url": item.get("url") or item.get("twitterUrl"), "title": item.get("text"), "uploader": (item.get("author") or {}).get("userName"), "duration": number(meta.get("duration_millis") if meta.get("duration_millis") is not None else meta.get("durationMillis"), 1000), "width": number(clip.get("original_info", {}).get("width")), "height": number(clip.get("original_info", {}).get("height")), "view_count": number(item.get("viewCount")), "timestamp": timestamp(item.get("createdAt")), "thumbnail": clip.get("media_url_https")}
        normalized = normalize_video(video)
        if normalized["url"] and normalized["url"] not in {v["url"] for v in videos}:
            videos.append(normalized)
    return videos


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
    return social_search(query, platform, cfg)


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
    deadline = time.monotonic() + cfg["downloadTimeoutSeconds"]
    def remaining():
        seconds = deadline - time.monotonic()
        if seconds <= 0:
            raise TimeoutError("Video transfer exceeded its time budget")
        return seconds
    output = ytdlp([
        "--no-playlist", "--no-simulate", "--no-progress", "--max-filesize", str(cfg["maxVideoMb"]) + "M",
        # Instagram can omit duration from extractor metadata. ffprobe below is
        # authoritative, so allow unknown metadata here and enforce the actual limit.
        "--match-filter", "duration <=? " + str(cfg["maxDurationSeconds"]),
        "--format", f"bv[height<={cfg['maxHeight']}]+ba/b[height<={cfg['maxHeight']}]/best",
        "--merge-output-format", "mp4", "--print", "after_move:filepath",
        "--output", str(Path(directory) / "video.%(ext)s"), "--", work["url"],
    ], remaining())
    lines = output.strip().splitlines()
    if not lines:
        raise ValueError("Downloader skipped video")
    path = Path(lines[-1]).resolve()
    if path.parent != Path(directory).resolve() or not path.is_file():
        raise ValueError("Downloader returned an invalid output file")
    if path.stat().st_size > cfg["maxVideoMb"] * 1024 * 1024:
        raise ValueError("Downloaded video exceeds size limit")
    def probe(file):
        return json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(file)], capture_output=True, text=True, check=True, timeout=min(30, remaining())).stdout)
    def validate(metadata):
        if not 0 < float(metadata["format"]["duration"]) <= cfg["maxDurationSeconds"]:
            raise ValueError("Downloaded video exceeds duration limit")
        streams = [s for s in metadata["streams"] if s.get("codec_type") == "video"]
        if not streams or any(int(s.get("height", 0)) <= 0 for s in streams):
            raise ValueError("Downloaded file has no valid video stream")
        return streams
    # Validate the source before spending time encoding. Some social sites provide only
    # their original resolution, so select that bounded file and resize it when necessary.
    streams = validate(probe(path))
    if any(int(s["height"]) > cfg["maxHeight"] for s in streams):
        normalized = Path(directory).resolve() / "video-normalized.mp4"
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", str(path), "-map", "0:v:0", "-map", "0:a:0?", "-vf", f"scale=-2:trunc(min(ih\\,{cfg['maxHeight']})/2)*2", "-c:v", "libx264", "-c:a", "aac", "-movflags", "+faststart", str(normalized)], capture_output=True, text=True, check=True, timeout=remaining())
        path = normalized
        streams = validate(probe(path))
    if any(int(s["height"]) > cfg["maxHeight"] for s in streams):
        raise ValueError("Downloaded video exceeds resolution limit")
    if path.stat().st_size > cfg["maxVideoMb"] * 1024 * 1024:
        raise ValueError("Downloaded video exceeds size limit")
    return path


def failure_reason(error):
    """Stable codes only. The API maps these to Admin text and drops anything else."""
    if isinstance(error, (TimeoutError, subprocess.TimeoutExpired)):
        return "timeout"
    command = getattr(error, "cmd", None) or []
    tool = command[0] if command else ""
    if tool == "curl":
        return "upload_rejected"
    if tool == "ffmpeg":
        return "resolution_limit"
    if tool == "ffprobe":
        return "invalid_media"
    if tool == "sudo" or (isinstance(error, RuntimeError) and "ffmpeg" in str(error).lower()):
        return "media_tools"
    if isinstance(error, ValueError):
        known = {
            "Downloaded video exceeds duration limit": "duration_limit",
            "Downloaded video exceeds size limit": "size_limit",
            "Downloaded video exceeds resolution limit": "resolution_limit",
            "Downloader skipped video": "skipped",
            "Downloaded file has no valid video stream": "invalid_media",
            "Downloader returned an invalid output file": "invalid_media",
            "Video transfer exceeded its time budget": "timeout",
            "Unexpected upload destination": "upload_rejected",
            "Cloudinary returned an unexpected asset": "upload_rejected",
        }
        if str(error) in known:
            return known[str(error)]
    diagnostic = str(getattr(error, "stderr", "") or "").lower()
    if "confirm" in diagnostic and "bot" in diagnostic:
        return "source_verification_required"
    if "login" in diagnostic or "log in" in diagnostic or "sign in" in diagnostic:
        return "source_login_required"
    if "certificate" in diagnostic:
        return "source_certificate_error"
    if "requested format" in diagnostic:
        return "format_unavailable"
    if isinstance(error, subprocess.CalledProcessError):
        return "source_unavailable"
    return "transfer_failed"


def report_failure(path, token, error):
    reason = failure_reason(error)
    try:
        api(path + "/failed", {**token, "reason": reason})
    except urllib.error.HTTPError as report_error:
        # An API that has not picked up this field yet still needs the lease released.
        if report_error.code != 400:
            raise
        api(path + "/failed", token)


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
                print(f"Import failed job={work['jobId']} error={type(error).__name__} reason={failure_reason(error)}", file=sys.stderr)
                report_failure(path, token, error)
    return processed


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        status = f" status={error.code}" if isinstance(error, urllib.error.HTTPError) else ""
        print(f"Runner stopped error={type(error).__name__}{status}", file=sys.stderr)
        sys.exit(1)
