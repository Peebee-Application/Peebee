import json
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import run as runner


CONFIG = {"maxVideoMb": 40, "maxDurationSeconds": 180, "maxHeight": 720, "downloadTimeoutSeconds": 300, "uploadTimeoutSeconds": 300, "jobsPerRun": 1, "discoveryLimit": 20, "searchResultLimit": 12}


class ImporterTests(unittest.TestCase):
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
        with patch.object(runner, "api", side_effect=[work, {"ok": True}]) as api, patch.object(runner, "download", side_effect=ValueError("failed")):
            runner.run()
            self.assertEqual(api.call_args.args[0], "jobs/job1/failed")


if __name__ == "__main__":
    unittest.main()
