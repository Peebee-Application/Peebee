"""Explicit hosted provider smoke check. No Peebee writes, downloads or publication."""
import json
import os
import sys
import urllib.error

from run import ApifyError, search_videos


def main():
    platform = os.environ.get("VERIFY_PLATFORM", "")
    platforms = ["tiktok", "x", "instagram", "facebook"] if platform == "all" else [platform]
    if any(p not in ("tiktok", "x", "instagram", "facebook") for p in platforms):
        raise ValueError("Choose a supported provider check")
    query = os.environ.get("VERIFY_QUERY", "Uganda food").strip()
    if not query or len(query) > 200:
        raise ValueError("Enter a search phrase of up to 200 characters")
    failed = False
    token = os.environ.get("APIFY_TOKEN", "").strip()
    print(json.dumps({"token_present": bool(token), "token_format_expected": token.startswith("apify_api_") and not any(c.isspace() for c in token)}))
    for provider in platforms:
        try:
            videos = search_videos(query, provider, {"searchResultLimit": 3, "downloadTimeoutSeconds": 300})
            measurable = sum(v["duration"] is not None and v["duration"] > 0 for v in videos)
            print(json.dumps({"provider": provider, "results": len(videos), "with_duration": measurable}))
            failed |= measurable == 0
        except Exception as error:
            # Never print upstream error bodies, tokens, or signed media addresses.
            print(json.dumps({"provider": provider, "error": type(error).__name__, "status": error.status if isinstance(error, ApifyError) else error.code if isinstance(error, urllib.error.HTTPError) else None, "reason": error.reason if isinstance(error, ApifyError) else None}))
            failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
