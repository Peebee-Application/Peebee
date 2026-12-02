import json
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
import urllib.error
from unittest.mock import patch

import run as runner


CONFIG = {"maxVideoMb": 40, "maxDurationSeconds": 180, "maxHeight": 720, "downloadTimeoutSeconds": 300, "uploadTimeoutSeconds": 300, "jobsPerRun": 1, "discoveryLimit": 20, "searchResultLimit": 12}


class ImporterTests(unittest.TestCase):
    def test_social_search_uses_bounded_video_search_and_normalizes_reels(self):
        instagram = {"type": "Video", "url": "https://www.instagram.com/p/ABC/", "caption": "Food", "ownerUsername": "chef", "videoDuration": 25.5, "dimensionsWidth": 1080, "dimensionsHeight": 1920, "videoPlayCount": 123, "timestamp": "2026-11-30T12:00:00Z", "displayUrl": "https://example.com/cover.jpg"}
        facebook = {"url": "https://www.facebook.com/reel/123/", "caption": "Food", "authorName": "Chef", "durationMs": 21000, "thumbnailUrl": "https://example.com/cover.jpg"}
        tweet = {"url": "https://x.com/chef/status/123", "text": "Food", "viewCount": 9, "author": {"userName": "chef"}, "createdAt": "Mon Nov 30 12:00:00 +0000 2026", "extendedEntities": {"media": [{"type": "video", "video_info": {"duration_millis": 25000}, "original_info": {"width": 720, "height": 1280}}]}}
        cases = [("instagram", instagram, "apify~instagram-search-scraper", "searchLimit", 25.5), ("facebook", facebook, "apify~facebook-search-scraper", "resultsLimit", 21), ("x", tweet, "apidojo~twitter-scraper-lite", "maxItems", 25)]
        for provider, item, actor, key, expected in cases:
            with self.subTest(provider=provider), patch.object(runner, "apify_items", return_value=[item, item]) as adapter:
                videos = runner.search_videos("Uganda food", provider, CONFIG)
                self.assertEqual(len(videos), 1)
                self.assertEqual(videos[0]["duration"], expected)
                self.assertEqual(adapter.call_args.args[0], actor)
                self.assertEqual(adapter.call_args.args[1][key], CONFIG["searchResultLimit"])
                if provider == "facebook":
                    self.assertIsNone(videos[0]["views"])
                    self.assertIsNone(videos[0]["height"])
                if provider == "x":
                    self.assertIn("filter:videos", adapter.call_args.args[1]["searchTerms"][0])

    def test_provider_errors_are_not_presented_as_empty_success_and_token_is_trimmed(self):
        with patch.dict(runner.os.environ, {"APIFY_TOKEN": " test-token\n"}), patch.object(runner.urllib.request, "build_opener") as opener:
            opener.return_value.open.return_value = io.BytesIO(b'[{"error":"access_denied"}]')
            with self.assertRaises(ValueError):
                runner.search_videos("food", "facebook", CONFIG)
            request = opener.return_value.open.call_args.args[0]
            self.assertEqual(request.get_header("Authorization"), "Bearer test-token")
            self.assertNotIn("test-token", request.full_url)
            opener.return_value.open.return_value = io.BytesIO(b'[{"error":"no_items"}]')
            self.assertEqual(runner.search_videos("food", "instagram", CONFIG), [])

    def test_x_search_does_not_return_image_only_posts(self):
        with patch.object(runner, "apify_items", return_value=[{"url": "https://x.com/chef/status/123", "extendedEntities": {"media": [{"type":"photo"}]}}]):
            self.assertEqual(runner.search_videos("food", "x", CONFIG), [])

    def test_search_can_use_public_listing_when_full_player_metadata_fails(self):
        listing = {"entries": [{"url": "https://www.youtube.com/watch?v=abcdefghijk", "title": "Food", "duration": 30, "view_count": 800}]}
        failure = subprocess.CalledProcessError(1, ["yt-dlp"], stderr="Sign in to confirm you're not a bot")
        with patch.object(runner, "ytdlp", side_effect=[failure, json.dumps(listing)]) as search:
            result = runner.search_videos("Uganda food", "youtube", CONFIG)
            self.assertIn("--flat-playlist", search.call_args.args[0])
            self.assertEqual(result[0]["views"], 800)
            self.assertIsNone(result[0]["width"])
            self.assertIsNone(result[0]["timestamp"])

    def test_api_identifies_service_and_normalizes_machine_credential(self):
        with patch.dict(runner.os.environ, {"PEEBEE_API_URL": "https://api.peebee.online", "STREAM_IMPORT_RUNNER_TOKEN": " test-only-token\n"}), patch.object(runner.urllib.request, "build_opener") as opener:
            opener.return_value.open.return_value = io.BytesIO(b'{"kind":"idle"}')
            self.assertEqual(runner.api("next", {}), {"kind": "idle"})
            request = opener.return_value.open.call_args.args[0]
            self.assertEqual(request.get_header("Authorization"), "Bearer test-only-token")
            self.assertEqual(request.get_header("User-agent"), "Peebee-Stream-Importer/1.0")

    def test_media_setup_is_lazy_and_does_not_reinstall_present_tools(self):
        with patch.object(runner.shutil, "which", return_value="/usr/bin/tool"), patch.object(runner.subprocess, "run") as install:
            runner.ensure_media_tools()
            install.assert_not_called()

    def test_media_setup_does_not_modify_an_unconfigured_host(self):
        with patch.object(runner.shutil, "which", return_value=None), patch.dict(runner.os.environ, {"STREAM_IMPORT_INSTALL_MEDIA_TOOLS": "false"}), patch.object(runner.subprocess, "run") as install:
            with self.assertRaises(RuntimeError):
                runner.ensure_media_tools()
            install.assert_not_called()
    def test_youtube_search_preserves_metadata_for_filtering(self):
        info = {"entries": [{"webpage_url": "https://www.youtube.com/watch?v=abcdefghijk", "title": "Food", "duration": 30, "width": 405, "height": 720, "view_count": 800}]}
        with patch.object(runner, "ytdlp", return_value=json.dumps(info)) as search:
            result = runner.search_videos("Uganda food", "youtube", CONFIG)
            self.assertEqual(search.call_args.args[0][-1], "ytsearch12:Uganda food")
            self.assertEqual(result[0]["views"], 800)
            self.assertEqual(result[0]["height"], 720)

    def test_saved_query_uses_same_search_adapter(self):
        source = {"query": "Uganda food", "platform": "youtube", "url": ""}
        with patch.object(runner, "search_videos", return_value=[]) as search:
            runner.discover({"source": source, "config": CONFIG})
            search.assert_called_once_with("Uganda food", "youtube", CONFIG)

    def test_discovery_uses_shorts_tab_and_keeps_creator(self):
        work = {"source": {"url": "https://www.youtube.com/@food"}, "config": CONFIG}
        with patch.object(runner, "ytdlp", return_value=json.dumps({"uploader": "Chef", "entries": [{"id": "abcdefghijk", "title": "Food"}]})) as download:
            videos = runner.discover(work)
            self.assertEqual(download.call_args.args[0][-1], "https://www.youtube.com/@food/shorts")
            self.assertEqual(videos[0]["url"], "https://www.youtube.com/watch?v=abcdefghijk")
            self.assertEqual(videos[0]["creator"], "Chef")

    def test_download_resizes_original_only_sources_and_checks_final_media(self):
        with tempfile.TemporaryDirectory() as directory:
            original = Path(directory) / "video.mp4"
            original.write_bytes(b"source")
            normalized = Path(directory) / "video-normalized.mp4"
            calls = []
            def process(args, **kwargs):
                calls.append(args)
                if args[0] == "ffmpeg":
                    normalized.write_bytes(b"normalized")
                    return subprocess.CompletedProcess(args, 0, "")
                height = 1080 if args[-1] == str(original.resolve()) else 720
                return subprocess.CompletedProcess(args, 0, json.dumps({"format": {"duration": "25"}, "streams": [{"codec_type": "video", "height": height}]}))
            with patch.object(runner, "ensure_media_tools"), patch.object(runner, "ytdlp", return_value=str(original)) as extractor, patch.object(runner.subprocess, "run", side_effect=process):
                self.assertEqual(runner.download({"config": CONFIG, "url": "https://www.facebook.com/reel/123/"}, directory), normalized.resolve())
                self.assertTrue(extractor.call_args.args[0][extractor.call_args.args[0].index("--format") + 1].endswith("/best"))
                self.assertEqual(extractor.call_args.args[0][extractor.call_args.args[0].index("--match-filter") + 1], "duration <=? 180")
                self.assertEqual([args[0] for args in calls], ["ffprobe", "ffmpeg", "ffprobe"])
                self.assertIn("scale=-2:trunc(min(ih\\,720)/2)*2", calls[1])
            normalized.write_bytes(b"stale")
            with patch.object(runner, "ensure_media_tools"), patch.object(runner, "ytdlp", return_value=str(original)), patch.object(runner.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, json.dumps({"format": {"duration": "25"}, "streams": []}))):
                with self.assertRaisesRegex(ValueError, "valid video"):
                    runner.download({"config": CONFIG, "url": "https://www.facebook.com/reel/123/"}, directory)

    def test_download_checks_actual_media_and_file_stays_in_temporary_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "video.mp4"
            file.write_bytes(b"test")
            probe = subprocess.CompletedProcess([], 0, json.dumps({"format": {"duration": "25"}, "streams": [{"codec_type": "video", "height": 720}]}))
            with patch.object(runner, "ensure_media_tools"), patch.object(runner, "ytdlp", return_value=str(file)), patch.object(runner.subprocess, "run", return_value=probe):
                self.assertEqual(runner.download({"config": CONFIG, "url": "https://www.youtube.com/watch?v=abcdefghijk"}, directory), file.resolve())
                with self.assertRaisesRegex(ValueError, "duration"):
                    runner.download({"config": {**CONFIG, "maxDurationSeconds": 10}, "url": "https://www.youtube.com/watch?v=abcdefghijk"}, directory)
            with patch.object(runner, "ensure_media_tools"), patch.object(runner, "ytdlp", return_value=str(Path(directory).parent / "outside.mp4")):
                with self.assertRaisesRegex(ValueError, "output file"):
                    runner.download({"config": CONFIG, "url": "https://www.youtube.com/watch?v=abcdefghijk"}, directory)

    def test_upload_streams_file_to_cloudinary_and_checks_public_id(self):
        work = {"config": CONFIG, "upload": {"url": "https://api.cloudinary.com/v1_1/demo/video/upload", "publicId": "peebee/import", "fields": {"signature": "signed", "public_id": "peebee/import"}}}
        with patch.object(runner.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, '{"public_id":"peebee/import"}')) as process:
            runner.upload(work, Path("/tmp/video.mp4"))
            args = process.call_args.args[0]
            self.assertIn("file=@" + str(Path("/tmp/video.mp4")), args)
            self.assertNotIn("--location", args)
            self.assertNotIn("shell", process.call_args.kwargs)
        work["upload"]["url"] = "https://api.cloudinary.com.evil.test/video/upload"
        with self.assertRaisesRegex(ValueError, "destination"):
            runner.upload(work, Path("video.mp4"))

    def test_transfer_completes_job_and_removes_temporary_file(self):
        work = {"kind": "video", "jobId": "job1", "leaseToken": "lease", "url": "https://youtube.com/watch?v=abcdefghijk", "upload": {}, "config": CONFIG}
        calls = []
        def api(path, body):
            calls.append((path, body))
            return work if path == "next" else {"postId": "post1"}
        files = []
        def download(work, directory):
            file = Path(directory) / "video.mp4"
            file.write_bytes(b"test")
            files.append(file)
            return file
        with patch.object(runner, "api", side_effect=api), patch.object(runner, "download", side_effect=download), patch.object(runner, "upload") as upload:
            self.assertEqual(runner.run(), 1)
            upload.assert_called_once()
        self.assertEqual(calls[-1][0], "jobs/job1/complete")
        self.assertFalse(files[0].exists())

    def test_completed_cloudinary_transfer_resumes_without_redownload(self):
        work = {"kind": "video", "jobId": "job1", "leaseToken": "lease", "upload": {"alreadyUploaded": True}, "config": CONFIG}
        with patch.object(runner, "api", side_effect=[work, {"postId": "post1"}]), patch.object(runner, "download") as download, patch.object(runner, "upload") as upload:
            runner.run()
            download.assert_not_called()
            upload.assert_not_called()

    def test_failed_download_returns_job_for_retry(self):
        work = {"kind": "video", "jobId": "job1", "leaseToken": "lease", "upload": {}, "config": CONFIG}
        with patch.object(runner, "api", side_effect=[work, {"ok": True}]) as api, patch.object(runner, "download", side_effect=ValueError("Downloaded video exceeds duration limit")):
            runner.run()
            self.assertEqual(api.call_args.args[0], "jobs/job1/failed")
            self.assertEqual(api.call_args.args[1]["reason"], "duration_limit")

    def test_youtube_bot_check_is_a_safe_reason_code(self):
        error = subprocess.CalledProcessError(1, ["python", "-m", "yt_dlp"])
        error.stderr = "Sign in to confirm you're not a bot"
        self.assertEqual(runner.failure_reason(error), "source_verification_required")

    def test_old_api_still_accepts_a_failure_without_a_reason(self):
        work = {"kind": "video", "jobId": "job1", "leaseToken": "lease", "upload": {}, "config": CONFIG}
        def api(path, body):
            if path == "next":
                return work
            if "reason" in body:
                raise urllib.error.HTTPError(path, 400, "bad", hdrs=None, fp=None)
            return {"ok": True}
        with patch.object(runner, "api", side_effect=api), patch.object(runner, "download", side_effect=ValueError("failed")):
            self.assertEqual(runner.run(), 1)


if __name__ == "__main__":
    unittest.main()
