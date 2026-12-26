#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Telegram bot điều khiển worker PR.SOCIAL x Instagram (chạy trên GitHub Actions).

- Long-polling Telegram getUpdates (không cần webhook)
- Tự thoát sau max_runtime_minutes để nhường lượt cho workflow kế tiếp
- Lệnh: /start /run /stop /status /acc /log /help
"""

import json
import os
import sys
import time
import traceback
from datetime import datetime

import requests

from worker import Controller, load_config, SESSIONS_DIR

BOT_TOKEN = (os.environ.get("BOT_TOKEN") or "").strip()
ADMIN_ID_RAW = (os.environ.get("ADMIN_ID") or "").strip()
ADMIN_ID = int(ADMIN_ID_RAW) if ADMIN_ID_RAW.lstrip("-").isdigit() else 0

API = f"https://api.telegram.org/bot{BOT_TOKEN}"


# ───────────────────────────── Telegram helpers ─────────────────────────────

def api(method, **kwargs):
    try:
        r = requests.post(f"{API}/{method}", json=kwargs, timeout=30)
        return r.json()
    except Exception:
        return {"ok": False}


def send_message(chat_id, text, keyboard=None, parse_mode="HTML"):
    payload = {"chat_id": chat_id, "text": text, "parse_mode": parse_mode,
               "disable_web_page_preview": True}
    if keyboard is not None:
        payload["reply_markup"] = keyboard
    return api("sendMessage", **payload)


def edit_message(chat_id, message_id, text, keyboard=None):
    payload = {"chat_id": chat_id, "message_id": message_id, "text": text,
               "parse_mode": "HTML", "disable_web_page_preview": True}
    if keyboard is not None:
        payload["reply_markup"] = keyboard
    return api("editMessageText", **payload)


def answer_callback(cb_id, text=""):
    return api("answerCallbackQuery", callback_query_id=cb_id, text=text)


def main_keyboard():
    return {
        "inline_keyboard": [
            [{"text": "▶️ Bắt đầu chạy", "callback_data": "act:start"},
             {"text": "⏹ Dừng", "callback_data": "act:stop"}],
            [{"text": "📊 Trạng thái", "callback_data": "act:status"},
             {"text": "👤 Tài khoản", "callback_data": "act:accounts"}],
            [{"text": "📜 Log", "callback_data": "act:log"},
             {"text": "🔄 Làm mới", "callback_data": "act:status"}],
        ]
    }


# ───────────────────────────── Nội dung tin nhắn ─────────────────────────────

STATE_ICON = {
    "running": "🟢",
    "sleeping": "🟡",
    "session_dead": "🔴",
    "no_session": "⚪",
    "error": "🔴",
    "idle": "⚪",
}


def fmt_duration(sec):
    sec = int(max(0, sec))
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f"{h}h{m:02d}m"
    if m:
        return f"{m}m{s:02d}s"
    return f"{s}s"


def build_status(ctrl):
    if not ctrl.status:
        if ctrl.running():
            return "⏳ Worker đang khởi động..."
        return "⚪ Bot chưa chạy. Bấm <b>▶️ Bắt đầu chạy</b> để khởi động."

    lines = ["📊 <b>Trạng thái</b>"]
    if ctrl.started_at:
        lines.append(f"⏱ Phiên chạy: {fmt_duration(time.time() - ctrl.started_at)}")

    for acc_id, st in ctrl.status.items():
        icon = STATE_ICON.get(st.state, "⚪")
        lines.append(
            f"{icon} <b>{acc_id}</b> · {st.state} · ✅ {st.done} ❌ {st.failed}"
        )
        if st.note:
            lines.append(f"    └ {st.note}")

    if not ctrl.running():
        lines.append("\n⏹ Worker đã dừng.")
    return "\n".join(lines)


def build_accounts(ctrl):
    lines = ["👤 <b>Tài khoản</b>"]
    for acc in ctrl.config.get("accounts", []):
        acc_id = acc["id"]
        pr_ok = (SESSIONS_DIR / f"{acc_id}_pr.json").exists()
        ig_ok = (SESSIONS_DIR / f"{acc_id}_ig.json").exists()
        enabled = "bật" if acc.get("enabled", True) else "tắt"
        lines.append(
            f"• <b>{acc_id}</b> ({enabled}) — PR.SOCIAL {'✅' if pr_ok else '❌'} · Instagram {'✅' if ig_ok else '❌'}"
        )
    lines.append("\nThiếu ❌ → chạy <code>python login.py</code> trên máy bạn rồi thêm secret.")
    return "\n".join(lines)


def build_log(ctrl, limit=25):
    if not ctrl.logs:
        return "📜 Chưa có log."
    tail = list(ctrl.logs)[-limit:]
    body = "\n".join(t.replace("<", "&lt;").replace(">", "&gt;") for t in tail)
    return f"📜 <b>Log gần đây</b>\n<pre>{body}</pre>"


HELP_TEXT = (
    "🤖 <b>PR.SOCIAL × Instagram Bot</b>\n\n"
    "Bot tự nhận nhiệm vụ trên pr.social → mở Instagram → follow/like → "
    "kiểm tra → nhiệm vụ tiếp theo.\n\n"
    "<b>Lệnh:</b>\n"
    "/run — bắt đầu chạy tất cả acc\n"
    "/stop — dừng\n"
    "/status — xem trạng thái\n"
    "/acc — xem session từng acc\n"
    "/log — 25 dòng log gần nhất\n\n"
    "Nút bấm bên dưới cũng dùng được 👇"
)


# ───────────────────────────── Xử lý cập nhật ─────────────────────────────

def handle_update(ctrl, upd):
    if "callback_query" in upd:
        cq = upd["callback_query"]
        uid = (cq.get("from") or {}).get("id")
        cb_id = cq.get("id")
        msg = cq.get("message") or {}
        chat_id = msg.get("chat", {}).get("id")
        mid = msg.get("message_id")
        data = cq.get("data", "")

        if ADMIN_ID and uid != ADMIN_ID:
            answer_callback(cb_id, "Không có quyền.")
            return

        answer_callback(cb_id)

        if data == "act:start":
            if ctrl.running():
                edit_message(chat_id, mid, "⚙️ Bot đang chạy rồi.", main_keyboard())
            else:
                ctrl.start()
                edit_message(chat_id, mid,
                             "▶️ Đã bật worker. Chờ vài giây để các acc vào việc...",
                             main_keyboard())
        elif data == "act:stop":
            if ctrl.running():
                ctrl.stop()
                edit_message(chat_id, mid, "⏹ Đã ra lệnh dừng. Chờ worker đóng browser...",
                             main_keyboard())
            else:
                edit_message(chat_id, mid, "⚪ Bot đang không chạy.", main_keyboard())
        elif data == "act:status":
            edit_message(chat_id, mid, build_status(ctrl), main_keyboard())
        elif data == "act:accounts":
            edit_message(chat_id, mid, build_accounts(ctrl), main_keyboard())
        elif data == "act:log":
            edit_message(chat_id, mid, build_log(ctrl), main_keyboard())
        return

    msg = upd.get("message") or {}
    chat = msg.get("chat") or {}
    chat_id = chat.get("id")
    uid = (msg.get("from") or {}).get("id")
    text = (msg.get("text") or "").strip()
    if not text:
        return

    # Chỉ chủ bot điều khiển được
    if ADMIN_ID and uid != ADMIN_ID:
        if text.startswith("/start"):
            send_message(chat_id, "Bot này là riêng tư.")
        return

    cmd = text.split()[0].split("@")[0].lower()

    if cmd in ("/start", "/help"):
        send_message(chat_id, HELP_TEXT, main_keyboard())
    elif cmd == "/run":
        ok = ctrl.start()
        send_message(chat_id, "▶️ Đã bật worker." if ok else "⚙️ Bot đang chạy rồi.",
                     main_keyboard())
    elif cmd == "/stop":
        ctrl.stop()
        send_message(chat_id, "⏹ Đã ra lệnh dừng.", main_keyboard())
    elif cmd == "/status":
        send_message(chat_id, build_status(ctrl), main_keyboard())
    elif cmd == "/acc":
        send_message(chat_id, build_accounts(ctrl), main_keyboard())
    elif cmd == "/log":
        send_message(chat_id, build_log(ctrl), main_keyboard())
    else:
        send_message(chat_id, "Dùng /help để xem danh sách lệnh.", main_keyboard())


# ───────────────────────────── Main loop ─────────────────────────────

def main():
    if not BOT_TOKEN:
        print("Thiếu BOT_TOKEN (GitHub Secret).", flush=True)
        sys.exit(1)
    if not ADMIN_ID:
        print("Thiếu ADMIN_ID (GitHub Secret) — bot sẽ không phản hồi ai cả.", flush=True)

    config = load_config()
    ctrl = Controller(config, notify=lambda text: send_message(ADMIN_ID, text, main_keyboard()) if ADMIN_ID else None)

    max_runtime = float(config.get("settings", {}).get("max_runtime_minutes", 300)) * 60
    deadline = time.time() + max_runtime

    print("Bot khởi động. ADMIN_ID =", ADMIN_ID, flush=True)
    if ADMIN_ID:
        send_message(
            ADMIN_ID,
            "🟢 <b>Bot đã trực</b> (phiên GitHub Actions mới).\n"
            "Bấm <b>▶️ Bắt đầu chạy</b> hoặc gõ /run.",
            main_keyboard(),
        )

    offset = 0
    stop_sent = False

    while time.time() < deadline:
        try:
            r = requests.get(
                f"{API}/getUpdates",
                params={
                    "offset": offset,
                    "timeout": 25,
                    "allowed_updates": json.dumps(["message", "callback_query"]),
                },
                timeout=45,
            )
            data = r.json()
        except Exception:
            time.sleep(3)
            continue

        if not data.get("ok"):
            # token sai / mạng lỗi -> đợi rồi thử tiếp
            time.sleep(5)
            continue

        for upd in data.get("result", []):
            offset = max(offset, int(upd.get("update_id", 0)) + 1)
            try:
                handle_update(ctrl, upd)
            except Exception:
                print("handle_update error:", traceback.format_exc()[-300:], flush=True)

        # gần hết giờ -> dừng worker, báo cho chủ
        if not stop_sent and time.time() > deadline - 120:
            stop_sent = True
            ctrl.stop()
            if ADMIN_ID:
                send_message(
                    ADMIN_ID,
                    "⏳ Phiên chạy sắp hết giờ, bot đang nghỉ. "
                    "Khoảng 1-2 phút nữa phiên mới sẽ tự khởi động lại.",
                    main_keyboard(),
                )

    # chờ thread worker đóng gọn
    try:
        ctrl.stop()
        if ctrl.thread is not None:
            ctrl.thread.join(timeout=30)
    except Exception:
        pass

    print("Phiên chạy kết thúc.", flush=True)


if __name__ == "__main__":
    main()
