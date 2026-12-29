import unittest
from datetime import datetime, timezone
from unittest.mock import patch
from notify_discord import enabled, message, send, valid_webhook

class NotificationTest(unittest.TestCase):
    def test_deadline_taipei(self):
        self.assertTrue(enabled(datetime(2026,12,31,15,59,59,tzinfo=timezone.utc)))
        self.assertFalse(enabled(datetime(2026,12,31,16,0,0,tzinfo=timezone.utc)))

    def test_message_is_inferred_and_has_rank(self):
        text=message({"name":"Nagitololz","from":18,"to":20,"at":"2026-12-29T10:00:00Z"},lambda x:x[0])
        self.assertIn("Nagitololz",text)
        self.assertIn("#18 → #20",text)
        self.assertIn("推估落敗",text)

    def test_webhook_validation_and_single_attempt(self):
        url="https://discord.com/api/webhooks/123/test"
        self.assertTrue(valid_webhook(url))
        self.assertFalse(valid_webhook("https://discord.com.example.com/api/webhooks/123/test"))
        with patch("urllib.request.urlopen",side_effect=TimeoutError) as post:
            self.assertFalse(send(url,"test"))
            post.assert_called_once()
