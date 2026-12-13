import os
import sys
import unittest
from unittest.mock import patch

import notify_telegram


class NotifyTelegramTests(unittest.TestCase):
    def test_failure_alert_is_skipped_when_admin_chat_is_missing(self):
        environment = {
            "TELEGRAM_BOT_TOKEN": "test-token",
            "TELEGRAM_CHAT_ID": "group-chat",
        }
        with (
            patch.dict(os.environ, environment, clear=True),
            patch.object(sys, "argv", ["notify_telegram.py", "failure", "pipeline failed"]),
            patch("notify_telegram.requests.post") as post,
        ):
            self.assertEqual(notify_telegram.main(), 0)
            post.assert_not_called()

    def test_failure_alert_uses_admin_chat_instead_of_group_chat(self):
        environment = {
            "TELEGRAM_BOT_TOKEN": "test-token",
            "TELEGRAM_CHAT_ID": "group-chat",
            "TELEGRAM_ADMIN_CHAT_ID": "admin-chat",
        }
        with (
            patch.dict(os.environ, environment, clear=True),
            patch.object(sys, "argv", ["notify_telegram.py", "failure", "pipeline failed"]),
            patch("notify_telegram.requests.post") as post,
        ):
            self.assertEqual(notify_telegram.main(), 0)
            self.assertEqual(post.call_args.kwargs["json"]["chat_id"], "admin-chat")

    def test_success_notification_uses_group_chat(self):
        environment = {
            "TELEGRAM_BOT_TOKEN": "test-token",
            "TELEGRAM_CHAT_ID": "group-chat",
            "TELEGRAM_ADMIN_CHAT_ID": "admin-chat",
        }
        with (
            patch.dict(os.environ, environment, clear=True),
            patch.object(sys, "argv", ["notify_telegram.py", "success", "new lesson"]),
            patch("notify_telegram.requests.post") as post,
        ):
            self.assertEqual(notify_telegram.main(), 0)
            self.assertEqual(post.call_args.kwargs["json"]["chat_id"], "group-chat")


if __name__ == "__main__":
    unittest.main()
