"""Explicit hosted provider smoke check. No Peebee writes, uploads or publication."""
import json
import os
import subprocess
import sys
import tempfile
import urllib.error

from run import ApifyError, api, download, search_videos


def main():
    platform = os.environ.get("VERIFY_PLATFORM", "")
    platforms = ["youtube", "tiktok", "x", "instagram", "facebook"] if platform == "all" else [platform]
    if any(p not in ("youtube", "tiktok", "x", "instagram", "facebook") for p in platforms):
        raise ValueError("Choose a supported provider check")
    query = os.environ.get("VERIFY_QUERY", "Uganda food").strip()
    if not query or len(query) > 200:
        raise ValueError("Enter a search phrase of up to 200 characters")
    failed = False
    # Diagnostic fixture limits only; production imports use Admin settings from the API.
    config = {"searchResultLimit": 3, "downloadTimeoutSeconds": 300, "maxDurationSeconds": 180, "maxVideoMb": 40, "maxHeight": 720}
    token = os.environ.get("APIFY_TOKEN", "").strip()
    print(json.dumps({"token_present": bool(token), "token_format_expected": token.startswith("apify_api_") and not any(c.isspace() for c in token)}))
    for provider in platforms:
        try:
            videos = api("search-preview", {"query": query, "platform": provider})["videos"] if os.environ.get("VERIFY_API") == "true" else search_videos(query, provider, config)
            measurable = sum(v["duration"] is not None and v["duration"] > 0 for v in videos)
            print(json.dumps({"provider": provider, "results": len(videos), "with_duration": measurable}))
            failed |= measurable == 0
            if os.environ.get("VERIFY_DOWNLOAD") == "true":
                video = next((v for v in videos if v["duration"] is not None and 0 < v["duration"] <= config["maxDurationSeconds"]), None)
                if video is None:
                    raise ValueError("No short video candidate")
                with tempfile.TemporaryDirectory(prefix="peebee-source-check-") as directory:
                    path = download({"url": video["url"], "config": config}, directory)
                    print(json.dumps({"provider": provider, "download": "verified", "bytes": path.stat().st_size}))
        except Exception as error:
            # Never print upstream error bodies, tokens, or signed media addresses.
            diagnostic = str(getattr(error, "stderr", "") or "").lower()
            validation = {"Downloaded video exceeds duration limit": "duration_limit", "Downloaded video exceeds size limit": "size_limit", "Downloaded video exceeds resolution limit": "resolution_limit", "Downloader skipped video": "skipped", "No short video candidate": "no_short_candidate", "Downloaded file has no valid video stream": "invalid_media"}
            reason = error.reason if isinstance(error, ApifyError) else validation.get(str(error)) if isinstance(error, ValueError) else "source_login_required" if "login" in diagnostic or "log in" in diagnostic or "sign in" in diagnostic else "format_unavailable" if "requested format" in diagnostic else "source_unavailable" if isinstance(error, subprocess.CalledProcessError) else None
            print(json.dumps({"provider": provider, "error": type(error).__name__, "status": error.status if isinstance(error, ApifyError) else error.code if isinstance(error, urllib.error.HTTPError) else None, "reason": reason}))
            failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
