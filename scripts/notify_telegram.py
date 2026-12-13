import os
import sys
from pathlib import Path

import requests


def send_telegram(text: str, chat_id: str | None = None) -> bool:
    token = os.getenv("TELEGRAM_BOT_TOKEN")
    destination = chat_id or os.getenv("TELEGRAM_CHAT_ID")
    if not token or not destination:
        return False

    response = requests.post(
        f"https://api.telegram.org/bot{token}/sendMessage",
        json={"chat_id": destination, "text": text, "disable_web_page_preview": False},
        timeout=10,
    )
    response.raise_for_status()
    return True


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: notify_telegram.py <success|failure> [message]")
        return 2

    kind = sys.argv[1]
    if kind == "success":
        message = sys.argv[2] if len(sys.argv) > 2 else "Daily15 has a new lesson."
        if not os.getenv("TELEGRAM_BOT_TOKEN") or not os.getenv("TELEGRAM_CHAT_ID"):
            print("Telegram success notification skipped: bot token or group chat ID is not configured.")
            return 0
        return 0 if send_telegram(message) else 1

    if kind != "failure":
        print(f"Invalid notification type: {kind}", file=sys.stderr)
        return 2

    admin_chat_id = os.getenv("TELEGRAM_ADMIN_CHAT_ID")
    if not os.getenv("TELEGRAM_BOT_TOKEN") or not admin_chat_id:
        print(
            "Telegram failure alert skipped: TELEGRAM_BOT_TOKEN and "
            "TELEGRAM_ADMIN_CHAT_ID are required.",
            file=sys.stderr,
        )
        return 0

    message = "Daily15 pipeline failed. No group notification was sent.\n"
    message += " ".join(sys.argv[2:])
    return 0 if send_telegram(message, admin_chat_id) else 1


if __name__ == "__main__":
    raise SystemExit(main())
