import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from review_log import curl_get


class ReviewHTTPLogTest(unittest.TestCase):
    def test_timeout_then_success_keeps_both_attempts(self):
        with tempfile.TemporaryDirectory() as root:
            log = Path(root) / "steps.jsonl"
            url = "https://example.test/quotes"
            timeout = subprocess.CalledProcessError(28, ["curl", url])
            with patch.dict(os.environ, REVIEW_STEP_LOG=str(log)), \
                 patch("review_log.subprocess.check_output", side_effect=[timeout, b"ready"]), \
                 patch("review_log.time.sleep"):
                self.assertEqual(curl_get(url, timeout=15, retry=True), b"ready")
            events = list(map(json.loads, log.read_text().splitlines()))
            self.assertEqual([e["state"] for e in events], ["running", "failed", "running", "done"])
            self.assertEqual(events[0]["api"], "GET " + url)
            self.assertIn(events[1]["reason"], events[2]["name"])
            self.assertEqual(events[0]["id"], events[1]["id"])
            self.assertNotEqual(events[0]["id"], events[2]["id"])
            self.assertIn("elapsedMs", events[3])
